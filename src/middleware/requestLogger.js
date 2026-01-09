/**
 * Request/Response logging middleware
 * Logs all incoming requests and outgoing responses with timing and metadata
 */

const { v4: uuidv4 } = require('uuid');
const { logger, logRequest, logPerformance, createChildLogger } = require('../utils/logger');

/**
 * Generate a unique request ID
 * @returns {string} - UUID request ID
 */
const generateRequestId = () => {
  return uuidv4();
};

/**
 * Get request body size in bytes
 * @param {Object} body - Request body
 * @returns {number} - Size in bytes
 */
const getBodySize = (body) => {
  try {
    return Buffer.byteLength(JSON.stringify(body), 'utf8');
  } catch {
    return 0;
  }
};

/**
 * Sanitize sensitive fields from request body for logging
 * @param {Object} body - Request body
 * @returns {Object} - Sanitized body
 */
const sanitizeBodyForLog = (body) => {
  if (!body || typeof body !== 'object') {
    return body;
  }

  const sensitiveFields = [
    'password',
    'token',
    'refresh_token',
    'access_token',
    'secret',
    'api_key',
    'credential',
    'authorization'
  ];

  const sanitized = { ...body };
  for (const field of sensitiveFields) {
    if (sanitized[field]) {
      sanitized[field] = '[REDACTED]';
    }
  }

  return sanitized;
};

/**
 * Request logging middleware
 * Logs incoming request details and generates request ID
 */
const requestLogger = (req, res, next) => {
  // Generate request ID for tracing
  req.requestId = req.headers['x-request-id'] || generateRequestId();
  res.setHeader('X-Request-ID', req.requestId);

  // Record request start time
  const startTime = process.hrtime();

  // Create child logger with request context
  req.logger = createChildLogger({
    requestId: req.requestId,
    ip: req.ip || req.connection.remoteAddress
  });

  // Log request details
  const requestData = {
    requestId: req.requestId,
    method: req.method,
    url: req.originalUrl,
    ip: req.ip || req.connection.remoteAddress,
    userAgent: req.get('User-Agent'),
    contentType: req.get('Content-Type'),
    contentLength: req.get('Content-Length'),
    referer: req.get('Referer')
  };

  if (req.body && Object.keys(req.body).length > 0) {
    requestData.bodySize = getBodySize(req.body);
    requestData.body = sanitizeBodyForLog(req.body);
  }

  req.logger.info('Incoming Request', requestData);

  // Capture original end function
  const originalEnd = res.end;

  // Override end function to log response
  res.end = function (chunk, encoding) {
    // Calculate duration
    const diff = process.hrtime(startTime);
    const durationMs = (diff[0] * 1e3 + diff[1] * 1e-6).toFixed(2);

    // Log response
    const responseData = {
      requestId: req.requestId,
      method: req.method,
      url: req.originalUrl,
      statusCode: res.statusCode,
      duration: `${durationMs}ms`,
      contentLength: res.get('Content-Length')
    };

    // Log performance metrics for slow requests
    const durationNum = parseFloat(durationMs);
    if (durationNum > 1000) {
      logPerformance('slow_request', durationNum, {
        method: req.method,
        url: req.originalUrl,
        requestId: req.requestId
      });
    }

    // Log request using the dedicated function
    logRequest(req, res, durationMs);

    // Call original end function
    originalEnd.call(this, chunk, encoding);
  };

  next();
};

/**
 * Morgan-style request logging for HTTP requests
 * Can be used as an alternative to the above middleware
 */
const httpRequestLogger = (req, res, next) => {
  const startTime = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - startTime;
    
    const logLine = {
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      duration: `${duration}ms`,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      contentLength: res.get('Content-Length')
    };

    if (res.statusCode >= 400) {
      logger.warn('HTTP Request Failed', logLine);
    } else {
      logger.http('HTTP Request', logLine);
    }
  });

  next();
};

/**
 * Log request body for debugging (use with caution in production)
 * Only logs when DEBUG_REQUEST_BODY=true
 */
const debugRequestBody = (req, res, next) => {
  if (process.env.DEBUG_REQUEST_BODY === 'true' && req.body) {
    req.logger.debug('Request Body', {
      requestId: req.requestId,
      body: sanitizeBodyForLog(req.body)
    });
  }
  next();
};

/**
 * Add response time header
 */
const responseTimeHeader = (req, res, next) => {
  const startTime = process.hrtime();

  // Override the writeHead method to add the header before sending
  const originalWriteHead = res.writeHead;
  res.writeHead = function(statusCode, statusMessage, headers) {
    const diff = process.hrtime(startTime);
    const time = (diff[0] * 1e3 + diff[1] * 1e-6).toFixed(0);

    // Add response time header
    if (typeof headers === 'object') {
      headers['X-Response-Time'] = `${time}ms`;
    } else {
      res.setHeader('X-Response-Time', `${time}ms`);
    }

    return originalWriteHead.call(this, statusCode, statusMessage, headers);
  };

  next();
};

module.exports = {
  requestLogger,
  httpRequestLogger,
  debugRequestBody,
  responseTimeHeader,
  generateRequestId,
  sanitizeBodyForLog
};
