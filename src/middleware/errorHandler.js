/**
 * Centralized error handling middleware
 * Provides consistent error responses and proper error logging
 */

const { logger, logSecurityEvent } = require('../utils/logger');

/**
 * Custom error class for API errors
 */
class ApiError extends Error {
  constructor(statusCode, message, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Error types for better categorization
 */
const ErrorTypes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  AUTHENTICATION_ERROR: 'AUTHENTICATION_ERROR',
  AUTHORIZATION_ERROR: 'AUTHORIZATION_ERROR',
  NOT_FOUND_ERROR: 'NOT_FOUND_ERROR',
  CONFLICT_ERROR: 'CONFLICT_ERROR',
  RATE_LIMIT_ERROR: 'RATE_LIMIT_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  DATABASE_ERROR: 'DATABASE_ERROR',
  EXTERNAL_SERVICE_ERROR: 'EXTERNAL_SERVICE_ERROR'
};

/**
 * Map HTTP status codes to error types
 * @param {number} statusCode - HTTP status code
 * @returns {string} - Error type
 */
const getErrorType = (statusCode) => {
  switch (statusCode) {
    case 400:
      return ErrorTypes.VALIDATION_ERROR;
    case 401:
      return ErrorTypes.AUTHENTICATION_ERROR;
    case 403:
      return ErrorTypes.AUTHORIZATION_ERROR;
    case 404:
      return ErrorTypes.NOT_FOUND_ERROR;
    case 409:
      return ErrorTypes.CONFLICT_ERROR;
    case 429:
      return ErrorTypes.RATE_LIMIT_ERROR;
    case 500:
      return ErrorTypes.INTERNAL_ERROR;
    default:
      return ErrorTypes.INTERNAL_ERROR;
  }
};

/**
 * Sanitize error message to avoid leaking sensitive information
 * @param {string} message - Original error message
 * @param {boolean} isProduction - Whether running in production
 * @returns {string} - Sanitized error message
 */
const sanitizeErrorMessage = (message, isProduction) => {
  // Never expose sensitive information in production
  if (isProduction) {
    const sensitivePatterns = [
      /password/i,
      /secret/i,
      /token/i,
      /key/i,
      /credential/i,
      /private/i
    ];

    for (const pattern of sensitivePatterns) {
      if (pattern.test(message)) {
        return 'An error occurred while processing your request';
      }
    }
  }
  return message;
};

/**
 * Centralized error handler middleware
 */
const errorHandler = (err, req, res, next) => {
  const isProduction = process.env.NODE_ENV === 'production';
  
  // Default values
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let errorType = getErrorType(statusCode);
  let details = err.details || null;

  // Handle specific error types
  if (err.name === 'ValidationError') {
    // Mongoose validation error
    statusCode = 400;
    message = 'Validation failed';
    errorType = ErrorTypes.VALIDATION_ERROR;
    details = err.errors;
  } else if (err.name === 'CastError') {
    // Mongoose cast error (invalid ObjectId)
    statusCode = 400;
    message = 'Invalid ID format';
    errorType = ErrorTypes.VALIDATION_ERROR;
  } else if (err.code === 11000) {
    // MongoDB duplicate key error
    statusCode = 409;
    message = 'Resource already exists';
    errorType = ErrorTypes.CONFLICT_ERROR;
    details = err.keyValue;
  } else if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    message = 'Invalid token';
    errorType = ErrorTypes.AUTHENTICATION_ERROR;
  } else if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Token has expired';
    errorType = ErrorTypes.AUTHENTICATION_ERROR;
  }

  // Log the error
  const logData = {
    errorType,
    message: sanitizeErrorMessage(message, isProduction),
    statusCode,
    path: req.path,
    method: req.method,
    ip: req.ip,
    userId: req.user?.id || null,
    requestId: req.requestId || null,
    stack: isProduction ? undefined : err.stack
  };

  if (statusCode >= 500) {
    logger.error('Server Error', logData);
    
    // Log security events for certain error types
    if (errorType === ErrorTypes.AUTHENTICATION_ERROR || 
        errorType === ErrorTypes.AUTHORIZATION_ERROR) {
      logSecurityEvent('auth_failure', {
        path: req.path,
        ip: req.ip,
        userAgent: req.get('User-Agent')
      });
    }
  } else if (statusCode >= 400) {
    logger.warn('Client Error', logData);
  }

  // Send error response
  const response = {
    success: false,
    error: {
      type: errorType,
      message: sanitizeErrorMessage(message, isProduction),
      ...(details && { details }),
      ...(!isProduction && { stack: err.stack })
    },
    requestId: req.requestId || null
  };

  res.status(statusCode).json(response);
};

/**
 * Async handler wrapper to catch async errors
 * @param {Function} fn - Async route handler
 * @returns {Function} - Wrapped handler
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

/**
 * Not found handler for undefined routes
 */
const notFoundHandler = (req, res) => {
  const error = new ApiError(404, `Route ${req.method} ${req.path} not found`);
  errorHandler(error, req, res, null);
};

/**
 * Create a bad request error
 * @param {string} message - Error message
 * @param {Object} details - Additional details
 * @returns {ApiError} - ApiError instance
 */
const badRequest = (message, details = null) => {
  return new ApiError(400, message, details);
};

/**
 * Create an unauthorized error
 * @param {string} message - Error message
 * @returns {ApiError} - ApiError instance
 */
const unauthorized = (message = 'Authentication required') => {
  return new ApiError(401, message);
};

/**
 * Create a forbidden error
 * @param {string} message - Error message
 * @returns {ApiError} - ApiError instance
 */
const forbidden = (message = 'Access denied') => {
  return new ApiError(403, message);
};

/**
 * Create a not found error
 * @param {string} message - Error message
 * @returns {ApiError} - ApiError instance
 */
const notFound = (message = 'Resource not found') => {
  return new ApiError(404, message);
};

/**
 * Create a conflict error
 * @param {string} message - Error message
 * @param {Object} details - Additional details
 * @returns {ApiError} - ApiError instance
 */
const conflict = (message = 'Resource conflict', details = null) => {
  return new ApiError(409, message, details);
};

/**
 * Create an internal server error
 * @param {string} message - Error message
 * @returns {ApiError} - ApiError instance
 */
const internalError = (message = 'Internal server error') => {
  return new ApiError(500, message);
};

module.exports = {
  ApiError,
  ErrorTypes,
  errorHandler,
  asyncHandler,
  notFoundHandler,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  internalError
};
