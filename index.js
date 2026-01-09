require('dotenv').config();
const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

// Import new utilities and middleware
const { logger } = require('./src/utils/logger');
const { errorHandler, notFoundHandler, asyncHandler, ApiError } = require('./src/middleware/errorHandler');
const { requestLogger, responseTimeHeader } = require('./src/middleware/requestLogger');
const { rateLimitHealthCheck, rateLimitStrict } = require('./src/middleware/rateLimit');
const { validatePayloadSize, validateContentType, preventNoSQLInjection } = require('./src/middleware/validation');
const { sanitizeBody } = require('./src/middleware/securityValidation');

// Import routes
const authRoutes = require('./src/routes/auth');
const adminRoutes = require('./src/routes/admin');
const authorizationRoutes = require('./src/routes/authorization');
const registryRoutes = require('./src/routes/registry');
const rolesRoutes = require('./src/routes/roles');
const permissionsRoutes = require('./src/routes/permissions');

// Import middleware
const { authenticateToken } = require('./src/middleware/authMiddleware');
const { csrfProtection, injectCsrfToken } = require('./src/middleware/csrfMiddleware');

// Import scalability services
const { initRedis, isRedisAvailable, getGlobalRegistry } = require('./src/services/cacheService');
const { getAllStats: getCircuitBreakerStats } = require('./src/utils/circuitBreaker');

// Import new services
const sessionService = require('./src/services/sessionService');
const metricsService = require('./src/services/metricsService');
const { initMetrics, metricsMiddleware, metricsEndpoint, healthEndpoint, prometheusMetrics } = require('./src/services/metricsService');
const { runMigrations } = require('./src/utils/migration');

const app = express();

// Trust proxy for accurate IP detection behind load balancers
app.set('trust proxy', true);

// ============================================
// SECURITY MIDDLEWARE
// ============================================

// Security middleware - Configure helmet with additional headers
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'unsafe-inline'"], // Allow inline event handlers
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      styleSrcElem: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
      upgradeInsecureRequests: []
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "same-origin" }
}));

// Enhanced CORS configuration
app.use(cors({
  origin: (origin, callback) => {
    const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || ['*'];
    
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) {
      return callback(null, true);
    }
    
    if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      logger.warn('CORS blocked origin', { origin, allowedOrigins });
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-ID', 'X-Client-Version'],
  exposedHeaders: ['X-CSRF-Token', 'X-Request-ID', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
  maxAge: 86400, // 24 hours
  preflightContinue: false
}));

// Cookie parser middleware
app.use(cookieParser());

// Body parsing middleware with size limits and content type validation
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Validate content type for state-changing requests
app.use(validateContentType(['application/json']));

// NoSQL injection prevention
app.use(preventNoSQLInjection);

// Request body sanitization
app.use(sanitizeBody);

// ============================================
// REQUEST LOGGING & MONITORING
// ============================================

// Metrics middleware
app.use(metricsMiddleware);

// Request ID generation and logging
app.use(requestLogger);

// Response time header
app.use(responseTimeHeader);

// ============================================
// SECURE RESPONSE HEADERS
// ============================================

app.use((req, res, next) => {
  // Prevent clickjacking
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Enable XSS filter
  res.setHeader('X-XSS-Protection', '1; mode=block');
  // Referrer policy
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Permissions policy
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  // Cache control for sensitive endpoints
  if (req.path.startsWith('/auth') || req.path.startsWith('/authorization') || req.path.startsWith('/admin')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// ============================================
// RATE LIMITING (Each endpoint has its own tier-specific rate limiting)
// ============================================
// Note: Global rate limiting removed to avoid double-limiting.
// Each route uses appropriate tier-specific rate limiters:
// - Tier 1 (Auth): rateLimitLogin, rateLimitAuth, rateLimitPasswordReset
// - Tier 2 (Session): rateLimitSession, rateLimitRefresh
// - Tier 3 (Read): rateLimitRead, rateLimitRegistry
// - Tier 4 (Admin): rateLimitAdminMutation, rateLimitAdminRead
// See src/routes/*.js for individual endpoint configurations.

// Skip rate limiting for health check endpoints in production
app.use((req, res, next) => {
  if (req.path.startsWith('/health') && process.env.NODE_ENV === 'production') {
    return next();
  }
  next();
});

// ============================================
// DATABASE CONNECTION WITH OPTIMIZED POOLING
// ============================================

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/authsystem', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      // Connection pool optimization
      maxPoolSize: parseInt(process.env.DB_POOL_SIZE) || 10,
      minPoolSize: parseInt(process.env.DB_MIN_POOL_SIZE) || 2,
      maxIdleTimeMS: parseInt(process.env.DB_MAX_IDLE_TIME) || 30000,
      waitQueueTimeoutMS: parseInt(process.env.DB_WAIT_TIMEOUT) || 30000,
      // Server selection options
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      // Retry settings
      retryWrites: true,
    });

    logger.info('MongoDB Connected', { 
      host: conn.connection.host,
      poolSize: conn.connection.poolSize
    });
    
    // Log connection pool status
    conn.connection.on('connected', () => {
      logger.info('MongoDB connection pool established');
    });
    
    conn.connection.on('error', (err) => {
      logger.error('MongoDB connection error', { error: err.message });
    });
    
    conn.connection.on('disconnected', () => {
      logger.warn('MongoDB disconnected - attempting to reconnect');
    });
    
  } catch (error) {
    logger.error('Database connection failed', { error: error.message });
    process.exit(1);
  }
};

// ============================================
// CACHE INITIALIZATION
// ============================================

const initCache = async () => {
  try {
    const redisAvailable = await isRedisAvailable();
    if (redisAvailable) {
      initRedis();
      logger.info('Redis cache initialized successfully');
    } else {
      logger.warn('Redis is not available - caching will be disabled');
    }
  } catch (error) {
    logger.warn('Redis initialization failed - caching will be disabled', { error: error.message });
  }
};

// ============================================
// STATIC FILES
// ============================================

// Serve admin panel static files
app.use('/admin', express.static(path.join(__dirname, 'src/views')));

// ============================================
// ROUTES
// ============================================

// Inject CSRF token for authenticated routes
app.use('/auth', injectCsrfToken);

// CSRF protection for state-changing requests
app.use('/auth', csrfProtection({
  ignoredMethods: ['GET', 'HEAD', 'OPTIONS'],
  tokenHeader: 'x-csrf-token',
  cookieName: 'csrf_token'
}));

// Mount routes (each route has its own tier-specific rate limiting)
app.use('/auth', authRoutes);
app.use('/admin', adminRoutes);
app.use('/authorization', authorizationRoutes);
app.use('/registry', registryRoutes);
app.use('/roles', rolesRoutes);
app.use('/permissions', permissionsRoutes);

// Admin panel routes
app.get('/admin/login', injectCsrfToken, (req, res) => {
  res.sendFile(path.join(__dirname, 'src/views/login.html'));
});

app.get('/admin/users', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/views/users.html'));
});

app.get('/admin/roles', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/views/roles.html'));
});

app.get('/admin/pages', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/views/pages.html'));
});

app.get('/admin/permissions', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/views/permissions.html'));
});

app.get('/admin/pages/:pageId/elements', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/views/elements.html'));
});

// Protected route example
app.get('/profile', authenticateToken, (req, res) => {
  res.json({
    success: true,
    data: {
      user: req.user
    }
  });
});

// ============================================
// HEALTH CHECK ENDPOINTS
// ============================================

// Basic health check (no rate limiting for load balancers)
app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Server is running',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    uptime: process.uptime()
  });
});

// Detailed health check
app.get('/health/details', rateLimitHealthCheck, async (req, res) => {
  try {
    const mongooseState = mongoose.connection.readyState;
    const states = {
      0: 'disconnected',
      1: 'connected',
      2: 'connecting',
      3: 'disconnecting'
    };

    const healthStatus = {
      status: mongooseState === 1 ? 'healthy' : 'unhealthy',
      timestamp: new Date().toISOString(),
      components: {
        database: {
          status: mongooseState === 1 ? 'healthy' : 'unhealthy',
          state: states[mongooseState]
        },
        cache: {
          status: (await isRedisAvailable()) ? 'healthy' : 'degraded'
        }
      },
      metrics: {
        uptime: process.uptime(),
        memoryUsage: process.memoryUsage(),
        cpuUsage: process.cpuUsage()
      }
    };

    const statusCode = healthStatus.status === 'healthy' ? 200 : 503;
    res.status(statusCode).json(healthStatus);
  } catch (error) {
    logger.error('Health check failed', { error: error.message });
    res.status(503).json({
      success: false,
      status: 'unhealthy',
      error: error.message
    });
  }
});

// Readiness check (for Kubernetes)
app.get('/ready', async (req, res) => {
  try {
    // Check database connection
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        ready: false,
        reason: 'Database not connected'
      });
    }

    res.status(200).json({
      ready: true,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      ready: false,
      reason: error.message
    });
  }
});

// Liveness check (for Kubernetes)
app.get('/live', (req, res) => {
  res.status(200).json({
    live: true,
    timestamp: new Date().toISOString()
  });
});

// Scalability health check
app.get('/health/scalability', rateLimitHealthCheck, async (req, res) => {
  try {
    const redisAvailable = await isRedisAvailable();
    const circuitBreakerStats = getCircuitBreakerStats();
    
    res.status(200).json({
      success: true,
      timestamp: new Date().toISOString(),
      scalability: {
        cache: {
          redis: {
            status: redisAvailable ? 'connected' : 'unavailable'
          },
          status: redisAvailable ? 'healthy' : 'degraded'
        },
        circuitBreakers: circuitBreakerStats,
        horizontalScaling: {
          ready: true,
          note: 'Application is stateless and ready for horizontal scaling'
        }
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Scalability check failed',
      error: error.message
    });
  }
});

// Metrics endpoint
app.get('/metrics', metricsEndpoint);

// Prometheus metrics endpoint
app.get('/metrics/prometheus', (req, res) => {
  res.set('Content-Type', 'text/plain');
  res.send(prometheusMetrics());
});

// ============================================
// ERROR HANDLING
// ============================================

// 404 handler
app.use(notFoundHandler);

// Centralized error handler
app.use(errorHandler);

// ============================================
// GRACEFUL SHUTDOWN
// ============================================

const gracefulShutdown = async (signal) => {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  // Stop accepting new connections
  const serverClosePromise = new Promise((resolve) => {
    if (server) {
      server.close(() => {
        logger.info('HTTP server closed');
        resolve();
      });
    } else {
      resolve();
    }
  });

  // Set a timeout for graceful shutdown
  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error('Graceful shutdown timeout'));
    }, 30000); // 30 seconds
  });

  try {
    // Stop session cleanup
    sessionService.stopSessionCleanup();
    
    // Close database connection
    logger.info('Closing database connections...');
    await mongoose.connection.close();
    logger.info('Database connections closed');

    // Wait for server to close or timeout
    await Promise.race([serverClosePromise, timeoutPromise]);
    
    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error('Error during graceful shutdown', { error: error.message });
    process.exit(1);
  }
};

// Register shutdown handlers
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception', { error: error.message, stack: error.stack });
  process.exit(1);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection', { reason: reason?.message || reason });
});

// ============================================
// SERVER STARTUP
// ============================================

let server;

const startServer = async () => {
  // Connect to database
  await connectDB();
  
  // Run migrations
  try {
    await runMigrations();
    logger.info('Database migrations completed');
  } catch (error) {
    logger.warn('Migration run skipped or failed:', error.message);
  }
  
  // Initialize cache (non-blocking)
  initCache();
  
  // Initialize metrics collection
  initMetrics();
  
  // Initialize session cleanup scheduler
  sessionService.initSessionCleanup();
  
  const PORT = process.env.PORT || 5000;
  
  server = app.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`, {
      environment: process.env.NODE_ENV || 'development',
      version: process.env.npm_package_version || '1.0.0'
    });
  });
};

// Start the server
startServer();

module.exports = app;
