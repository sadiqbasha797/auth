/**
 * Metrics and Monitoring Service
 * Collects and exposes application metrics for monitoring
 */

const { logger } = require('../utils/logger');

// Metrics storage
const metrics = {
  requests: {
    total: 0,
    success: 0,
    errors: 0,
    byEndpoint: {},
    byStatusCode: {}
  },
  auth: {
    loginAttempts: 0,
    loginSuccess: 0,
    loginFailures: 0,
    logoutCount: 0,
    tokenRefreshes: 0
  },
  sessions: {
    active: 0,
    totalCreated: 0,
    totalExpired: 0,
    totalRevoked: 0
  },
  system: {
    uptime: 0,
    memoryUsage: {},
    cpuUsage: {}
  }
};

// Circular buffer for response times (last 100 requests)
const responseTimes = [];

/**
 * Initialize metrics collection
 */
const initMetrics = () => {
  // Reset metrics on startup
  metrics.requests.total = 0;
  metrics.requests.success = 0;
  metrics.requests.errors = 0;
  metrics.auth.loginAttempts = 0;
  metrics.auth.loginSuccess = 0;
  metrics.auth.loginFailures = 0;
  metrics.auth.logoutCount = 0;
  metrics.auth.tokenRefreshes = 0;
  metrics.sessions.active = 0;
  metrics.sessions.totalCreated = 0;
  metrics.sessions.totalExpired = 0;
  metrics.sessions.totalRevoked = 0;
  
  logger.info('Metrics collection initialized');
};

/**
 * Record a request
 */
const recordRequest = (endpoint, method, statusCode, duration) => {
  metrics.requests.total++;
  
  if (statusCode >= 200 && statusCode < 400) {
    metrics.requests.success++;
  } else {
    metrics.requests.errors++;
  }
  
  // Track by endpoint
  const endpointKey = `${method}:${endpoint}`;
  if (!metrics.requests.byEndpoint[endpointKey]) {
    metrics.requests.byEndpoint[endpointKey] = { total: 0, success: 0, errors: 0 };
  }
  metrics.requests.byEndpoint[endpointKey].total++;
  if (statusCode >= 200 && statusCode < 400) {
    metrics.requests.byEndpoint[endpointKey].success++;
  } else {
    metrics.requests.byEndpoint[endpointKey].errors++;
  }
  
  // Track by status code
  if (!metrics.requests.byStatusCode[statusCode]) {
    metrics.requests.byStatusCode[statusCode] = 0;
  }
  metrics.requests.byStatusCode[statusCode]++;
  
  // Track response time
  responseTimes.push(duration);
  if (responseTimes.length > 100) {
    responseTimes.shift();
  }
};

/**
 * Record authentication event
 */
const recordAuthEvent = (event, success = true) => {
  metrics.auth.loginAttempts++;
  if (event === 'login') {
    if (success) {
      metrics.auth.loginSuccess++;
    } else {
      metrics.auth.loginFailures++;
    }
  } else if (event === 'logout') {
    metrics.auth.logoutCount++;
  } else if (event === 'refresh') {
    metrics.auth.tokenRefreshes++;
  }
};

/**
 * Record session event
 */
const recordSessionEvent = (event) => {
  if (event === 'create') {
    metrics.sessions.totalCreated++;
    metrics.sessions.active++;
  } else if (event === 'expire') {
    metrics.sessions.totalExpired++;
    if (metrics.sessions.active > 0) {
      metrics.sessions.active--;
    }
  } else if (event === 'revoke') {
    metrics.sessions.totalRevoked++;
    if (metrics.sessions.active > 0) {
      metrics.sessions.active--;
    }
  }
};

/**
 * Update system metrics
 */
const updateSystemMetrics = () => {
  metrics.system.uptime = process.uptime();
  metrics.system.memoryUsage = process.memoryUsage();
  metrics.system.cpuUsage = process.cpuUsage();
};

/**
 * Get all metrics
 */
const getMetrics = () => {
  updateSystemMetrics();
  
  // Calculate response time percentiles
  const sortedTimes = [...responseTimes].sort((a, b) => a - b);
  const p50 = sortedTimes[Math.floor(sortedTimes.length * 0.5)];
  const p95 = sortedTimes[Math.floor(sortedTimes.length * 0.95)];
  const p99 = sortedTimes[Math.floor(sortedTimes.length * 0.99)];
  
  return {
    requests: {
      ...metrics.requests,
      responseTimePercentiles: {
        p50,
        p95,
        p99,
        avg: responseTimes.length > 0 
          ? responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length 
          : 0
      }
    },
    auth: metrics.auth,
    sessions: metrics.sessions,
    system: metrics.system,
    timestamp: new Date().toISOString()
  };
};

/**
 * Get metrics summary for health checks
 */
const getMetricsSummary = () => {
  const totalRequests = metrics.requests.total;
  const errorRate = totalRequests > 0 
    ? (metrics.requests.errors / totalRequests * 100).toFixed(2) 
    : 0;
  
  return {
    status: errorRate < 5 ? 'healthy' : 'degraded',
    uptime: process.uptime(),
    errorRate: `${errorRate}%`,
    activeSessions: metrics.sessions.active,
    timestamp: new Date().toISOString()
  };
};

/**
 * Metrics middleware for Express
 */
const metricsMiddleware = (req, res, next) => {
  const startTime = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    recordRequest(req.path, req.method, res.statusCode, duration);
  });
  
  next();
};

/**
 * Metrics endpoint handler
 */
const metricsEndpoint = (req, res) => {
  res.json(getMetrics());
};

/**
 * Health endpoint with detailed metrics
 */
const healthEndpoint = (req, res) => {
  const summary = getMetricsSummary();
  const status = summary.status === 'healthy' ? 200 : 503;
  res.status(status).json(summary);
};

/**
 * Export metrics in Prometheus format
 */
const prometheusMetrics = () => {
  const metrics = getMetrics();
  
  let output = '';
  
  // HTTP requests
  output += `# HELP http_requests_total Total number of HTTP requests\n`;
  output += `# TYPE http_requests_total counter\n`;
  output += `http_requests_total ${metrics.requests.total}\n`;
  
  // HTTP request duration
  output += `# HELP http_request_duration_seconds HTTP request duration in seconds\n`;
  output += `# TYPE http_request_duration_seconds histogram\n`;
  if (metrics.requests.responseTimePercentiles.avg > 0) {
    output += `http_request_duration_seconds_bucket{le="0.1"} ${metrics.requests.responseTimePercentiles.p50 <= 100 ? 1 : 0}\n`;
    output += `http_request_duration_seconds_bucket{le="0.5"} ${metrics.requests.responseTimePercentiles.p50 <= 500 ? 1 : 0}\n`;
    output += `http_request_duration_seconds_bucket{le="1.0"} ${metrics.requests.responseTimePercentiles.p95 <= 1000 ? 1 : 0}\n`;
    output += `http_request_duration_seconds_bucket{le="+Inf"} 1\n`;
    output += `http_request_duration_seconds_sum ${metrics.requests.responseTimePercentiles.avg / 1000}\n`;
    output += `http_request_duration_seconds_count ${metrics.requests.total}\n`;
  }
  
  // Active sessions
  output += `# HELP active_sessions Current number of active sessions\n`;
  output += `# TYPE active_sessions gauge\n`;
  output += `active_sessions ${metrics.sessions.active}\n`;
  
  // Login attempts
  output += `# HELP login_attempts_total Total number of login attempts\n`;
  output += `# TYPE login_attempts_total counter\n`;
  output += `login_attempts_total ${metrics.auth.loginAttempts}\n`;
  
  // Uptime
  output += `# HELP process_uptime_seconds Process uptime in seconds\n`;
  output += `# TYPE process_uptime_seconds gauge\n`;
  output += `process_uptime_seconds ${metrics.system.uptime}\n`;
  
  // Memory
  output += `# HELP process_memory_bytes Process memory in bytes\n`;
  output += `# TYPE process_memory_bytes gauge\n`;
  output += `process_memory_bytes{type="heap"} ${metrics.system.memoryUsage.heapUsed || 0}\n`;
  output += `process_memory_bytes{type="rss"} ${metrics.system.memoryUsage.rss || 0}\n`;
  
  return output;
};

module.exports = {
  initMetrics,
  recordRequest,
  recordAuthEvent,
  recordSessionEvent,
  getMetrics,
  getMetricsSummary,
  metricsMiddleware,
  metricsEndpoint,
  healthEndpoint,
  prometheusMetrics
};
