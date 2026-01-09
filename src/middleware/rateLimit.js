/**
 * Production-Grade Rate Limiting Middleware
 * 
 * Rate limiting strategy by intent:
 * - Tier 1: Authentication endpoints (very strict, brute-force protection)
 * - Tier 2: Token & Session endpoints (strict but fair, session-based)
 * - Tier 3: Authenticated read APIs (relaxed, user-based)
 * - Tier 4: Admin mutation APIs (moderate, user-based)
 * 
 * CRITICAL: Rate limiting NEVER revokes sessions automatically.
 * 429 is NOT an auth error - it should never trigger logout.
 */

const { RateLimiterMemory, RateLimiterRedis } = require('rate-limiter-flexible');
const { verifyAccessToken } = require('../utils/jwtUtils');
const { getJwtSecret } = require('../utils/configUtils');

// Track failed login attempts by email for targeted rate limiting
const failedLoginAttempts = new Map();

// ============================================
// TIER 1: AUTHENTICATION ENDPOINTS (VERY STRICT)
// Brute-force protection for login, register, password reset
// ============================================

const authLimiter = new RateLimiterMemory({
  points: 5,           // 5 attempts
  duration: 60 * 15,   // per 15 minutes
  blockDuration: 60 * 5, // block for 5 minutes after exhaustion
});

// Per-IP limiter for auth (backup to email-based)
const authIpLimiter = new RateLimiterMemory({
  points: 10,          // 10 attempts per IP
  duration: 60 * 15,   // per 15 minutes
  blockDuration: 60 * 5,
});

// Password reset limiter (very strict)
const passwordResetLimiter = new RateLimiterMemory({
  points: 3,           // Only 3 attempts
  duration: 60 * 60,   // per hour
  blockDuration: 60 * 60 * 24, // Block for 24 hours
});

// ============================================
// TIER 2: SESSION ENDPOINTS (STRICT BUT FAIR)
// Refresh token, logout, session management
// ============================================

const sessionLimiter = new RateLimiterMemory({
  points: 30,          // 30 requests
  duration: 60,        // per minute
  blockDuration: 10,   // block for 10 seconds
});

// ============================================
// TIER 3: AUTHENTICATED READ APIs (RELAXED)
// User permissions, registry listings, roles, etc.
// Higher limits - never log users out
// ============================================

const readLimiter = new RateLimiterMemory({
  points: 200,         // 200 requests
  duration: 60,        // per minute
  blockDuration: 5,    // brief block, NO session revocation
});

// ============================================
// TIER 4: ADMIN MUTATION APIs (MODERATE)
// Permission grants, role changes, user management
// Per-user limits with audit logging
// ============================================

const adminMutationLimiter = new RateLimiterMemory({
  points: 30,          // 30 requests
  duration: 60,        // per minute
  blockDuration: 30,   // block for 30 seconds
});

// Admin read operations (less strict than mutations)
const adminReadLimiter = new RateLimiterMemory({
  points: 100,         // 100 requests
  duration: 60,        // per minute
  blockDuration: 5,
});

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Get client IP address
 */
const getClientIP = (req) => {
  return req.ip || 
         req.connection?.remoteAddress || 
         req.socket?.remoteAddress || 
         (req.connection?.socket ? req.connection.socket.remoteAddress : null) ||
         req.headers['x-forwarded-for']?.split(',')[0] ||
         'unknown';
};

/**
 * Get user ID from token (for user-based rate limiting)
 */
const getUserIdFromToken = (req) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      const jwtSecret = getJwtSecret();
      const tokenData = verifyAccessToken(token, jwtSecret);
      return tokenData.sub;
    }
  } catch (error) {
    // Token invalid or expired
  }
  return null;
};

/**
 * Get session ID from token
 */
const getSessionIdFromToken = (req) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      const jwtSecret = getJwtSecret();
      const tokenData = verifyAccessToken(token, jwtSecret);
      return tokenData.session_id;
    }
  } catch (error) {
    // Token invalid or expired
  }
  return null;
};

/**
 * Track failed login attempt by email
 */
const trackFailedLogin = (email) => {
  const key = `failed_login:${email}`;
  const attempts = (failedLoginAttempts.get(key) || 0) + 1;
  failedLoginAttempts.set(key, attempts);
  
  // Auto-cleanup after 15 minutes
  setTimeout(() => {
    failedLoginAttempts.delete(key);
  }, 15 * 60 * 1000);
  
  return attempts;
};

/**
 * Reset failed login counter on successful login
 */
const resetFailedLogin = (email) => {
  const key = `failed_login:${email}`;
  failedLoginAttempts.delete(key);
};

/**
 * Get failed login attempts for email
 */
const getFailedLoginAttempts = (email) => {
  const key = `failed_login:${email}`;
  return failedLoginAttempts.get(key) || 0;
};

// ============================================
// TIER 1: AUTHENTICATION RATE LIMITERS
// ============================================

/**
 * Rate limiter for login attempts
 * - Uses both IP and email for tracking
 * - Reset counter on successful login
 */
const rateLimitLogin = async (req, res, next) => {
  const clientIP = getClientIP(req);
  const { email } = req.body || {};
  
  try {
    // For failed attempts, use stricter limits
    if (email) {
      const failedCount = getFailedLoginAttempts(email);
      const points = Math.max(1, 5 - failedCount); // Decrease points as failures increase
      
      await authLimiter.consume(email, points);
    } else {
      await authLimiter.consume(clientIP);
    }
    
    next();
  } catch (rejRes) {
    // Get retry-after from the limiter response
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 300;
    
    res.setHeader('Retry-After', retryAfter);
    res.setHeader('X-RateLimit-Limit', authLimiter.points);
    res.setHeader('X-RateLimit-Remaining', 0);
    res.setHeader('X-RateLimit-Reset', Math.ceil(Date.now() / 1000) + retryAfter);
    
    res.status(429).json({
      success: false,
      message: 'Too many authentication attempts, please try again later',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'auth',
        retryAfter,
        message: 'Account temporarily locked due to multiple failed login attempts'
      }
    });
  }
};

/**
 * Rate limiter for password reset
 */
const rateLimitPasswordReset = async (req, res, next) => {
  const clientIP = getClientIP(req);
  
  try {
    await passwordResetLimiter.consume(clientIP);
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 3600;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Too many password reset attempts, please try again later',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'password_reset',
        retryAfter
      }
    });
  }
};

/**
 * Rate limiter for auth endpoints (register, refresh)
 */
const rateLimitAuth = async (req, res, next) => {
  const clientIP = getClientIP(req);
  
  try {
    await authIpLimiter.consume(clientIP);
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 300;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Too many authentication requests, please try again later',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'auth',
        retryAfter
      }
    });
  }
};

// ============================================
// TIER 2: SESSION RATE LIMITERS
// ============================================

/**
 * Rate limiter for session endpoints (logout, sessions list)
 * - Uses session ID when available
 * - Allows bursts for automatic token refresh
 */
const rateLimitSession = async (req, res, next) => {
  const clientIP = getClientIP(req);
  const sessionId = getSessionIdFromToken(req);
  const key = sessionId || clientIP;
  
  try {
    await sessionLimiter.consume(key);
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 10;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Too many session requests, please try again',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'session',
        retryAfter
      }
    });
  }
};

/**
 * Rate limiter for token refresh
 * - Very lenient - frontend auto-retries are normal
 * - Uses session ID if available
 */
const rateLimitRefresh = async (req, res, next) => {
  const clientIP = getClientIP(req);
  const sessionId = getSessionIdFromToken(req);
  const key = sessionId || clientIP;
  
  try {
    // Higher points for refresh since it's automatic
    await sessionLimiter.consume(key, 3); // Consume 3 points per refresh
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 5;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Token refresh rate exceeded, please wait',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'refresh',
        retryAfter
      }
    });
  }
};

// ============================================
// TIER 3: READ API RATE LIMITERS
// ============================================

/**
 * Rate limiter for read operations
 * - Relaxed limits for authenticated users
 * - Uses user ID when available
 * - NEVER punishes with session revocation
 */
const rateLimitRead = async (req, res, next) => {
  const clientIP = getClientIP(req);
  const userId = getUserIdFromToken(req);
  const key = userId || clientIP;
  
  try {
    await readLimiter.consume(key);
    next();
  } catch (rejRes) {
    // IMPORTANT: This is a rate limit, NOT an auth error
    // Do NOT revoke session, just return 429
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 1;
    
    res.setHeader('Retry-After', retryAfter);
    res.setHeader('X-RateLimit-Limit', readLimiter.points);
    res.setHeader('X-RateLimit-Remaining', 0);
    res.setHeader('X-RateLimit-Reset', Math.ceil(Date.now() / 1000) + retryAfter);
    
    res.status(429).json({
      success: false,
      message: 'Too many read requests, please slow down',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'read',
        retryAfter,
        message: 'Rate limit exceeded for read operations. Your session remains active.'
      }
    });
  }
};

/**
 * Rate limiter for registry read operations
 * - Very relaxed for page/element listings
 */
const rateLimitRegistry = async (req, res, next) => {
  const clientIP = getClientIP(req);
  const userId = getUserIdFromToken(req);
  const key = userId || clientIP;
  
  try {
    // Even more relaxed for registry
    await readLimiter.consume(key, 0.5); // Half a point
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 1;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Too many registry requests, please slow down',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'registry',
        retryAfter
      }
    });
  }
};

// ============================================
// TIER 4: ADMIN MUTATION RATE LIMITERS
// ============================================

/**
 * Rate limiter for admin mutation operations
 * - Moderate limits
 * - Uses user ID
 * - Always requires authentication
 */
const rateLimitAdminMutation = async (req, res, next) => {
  const clientIP = getClientIP(req);
  const userId = getUserIdFromToken(req);
  const key = userId || clientIP;
  
  try {
    await adminMutationLimiter.consume(key);
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 30;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Too many admin operations, please slow down',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'admin_mutation',
        retryAfter,
        message: 'Admin operation rate limit exceeded. Your session remains active.'
      }
    });
  }
};

/**
 * Rate limiter for admin read operations
 * - Less strict than mutations
 */
const rateLimitAdminRead = async (req, res, next) => {
  const clientIP = getClientIP(req);
  const userId = getUserIdFromToken(req);
  const key = userId || clientIP;
  
  try {
    await adminReadLimiter.consume(key);
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 5;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Too many admin read requests, please slow down',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'admin_read',
        retryAfter
      }
    });
  }
};

// ============================================
// GLOBAL/UTILITY RATE LIMITERS
// ============================================

/**
 * Health check rate limiter (very strict)
 */
const healthCheckLimiter = new RateLimiterMemory({
  points: 10,
  duration: 60,
});

const rateLimitHealthCheck = async (req, res, next) => {
  const clientIP = getClientIP(req);
  
  try {
    await healthCheckLimiter.consume(clientIP);
    next();
  } catch (rejRes) {
    res.status(429).json({
      success: false,
      message: 'Too many health check requests'
    });
  }
};

/**
 * Strict rate limiter for highly sensitive endpoints
 */
const strictLimiter = new RateLimiterMemory({
  points: 20,
  duration: 60 * 15,
  blockDuration: 60 * 5,
});

const rateLimitStrict = async (req, res, next) => {
  const clientIP = getClientIP(req);
  
  try {
    await strictLimiter.consume(clientIP);
    next();
  } catch (rejRes) {
    const retryAfter = Math.ceil(rejRes.msBeforeNext / 1000) || 300;
    
    res.setHeader('Retry-After', retryAfter);
    res.status(429).json({
      success: false,
      message: 'Rate limit exceeded for sensitive operation',
      error: {
        type: 'RATE_LIMIT_ERROR',
        tier: 'strict',
        retryAfter
      }
    });
  }
};

// ============================================
// RATE LIMIT INFO HELPERS
// ============================================

/**
 * Get rate limit headers for response
 */
const setRateLimitHeaders = (res, limiter, remaining = 0, resetIn = 0) => {
  try {
    res.setHeader('X-RateLimit-Limit', limiter.points);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, remaining));
    res.setHeader('X-RateLimit-Reset', Math.ceil(Date.now() / 1000) + resetIn);
  } catch (error) {
    // Headers not critical
  }
};

/**
 * Add rate limit info to successful response
 */
const addRateLimitInfo = (req, res, limiter) => {
  try {
    const userId = getUserIdFromToken(req);
    const clientIP = getClientIP(req);
    const key = userId || clientIP;
    
    limiter.get(key).then(rateLimiterRes => {
      if (rateLimiterRes) {
        res.setHeader('X-RateLimit-Limit', rateLimiterRes.points);
        res.setHeader('X-RateLimit-Remaining', Math.max(0, rateLimiterRes.points - rateLimiterRes.consumedPoints));
        res.setHeader('X-RateLimit-Reset', Math.ceil(rateLimiterRes.msBeforeNext / 1000) + Math.floor(Date.now() / 1000));
      }
    }).catch(() => {});
  } catch (error) {
    // Not critical
  }
};

// ============================================
// EXPORTS
// ============================================

module.exports = {
  // Tier 1: Authentication
  rateLimitLogin,
  rateLimitAuth,
  rateLimitPasswordReset,
  
  // Tier 2: Session
  rateLimitSession,
  rateLimitRefresh,
  
  // Tier 3: Read APIs
  rateLimitRead,
  rateLimitRegistry,
  
  // Tier 4: Admin
  rateLimitAdminMutation,
  rateLimitAdminRead,
  
  // Utility
  rateLimitStrict,
  rateLimitHealthCheck,
  
  // Helpers
  getClientIP,
  getUserIdFromToken,
  getSessionIdFromToken,
  trackFailedLogin,
  resetFailedLogin,
  setRateLimitHeaders,
  addRateLimitInfo,
  
  // For backwards compatibility
  authLimiter,
  apiLimiter: readLimiter,
  adminActionLimiter: adminMutationLimiter,
  strictApiLimiter: strictLimiter,
  healthCheckLimiter
};
