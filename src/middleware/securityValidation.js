/**
 * Enhanced Input Sanitization and Validation Middleware
 * Provides comprehensive input validation with security focus
 */

const Joi = require('joi');
const { badRequest, tooManyRequests } = require('./errorHandler');
const rateLimit = require('rate-limiter-flexible');

/**
 * Common validation schemas with enhanced security
 */
const Schemas = {
  // Enhanced registration with password confirmation
  register: Joi.object({
    username: Joi.string()
      .min(3)
      .max(30)
      .pattern(/^[a-zA-Z0-9_-]+$/)
      .required()
      .messages({
        'string.min': 'Username must be at least 3 characters',
        'string.max': 'Username cannot exceed 30 characters',
        'string.pattern.base': 'Username can only contain letters, numbers, underscores, and hyphens'
      }),
    email: Joi.string()
      .email()
      .required()
      .messages({
        'string.email': 'Please provide a valid email address'
      }),
    password: Joi.string()
      .min(12)
      .max(128)
      .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
      .required()
      .messages({
        'string.min': 'Password must be at least 12 characters',
        'string.pattern.base': 'Password must contain uppercase, lowercase, number, and special character'
      }),
    confirmPassword: Joi.string()
      .valid(Joi.ref('password'))
      .required()
      .messages({
        'any.only': 'Passwords do not match'
      }),
    device: Joi.string()
      .max(100)
      .required(),
    ip: Joi.string()
      .ip({ version: ['ipv4', 'ipv6'] })
      .required()
  }),

  // Enhanced login
  login: Joi.object({
    email: Joi.string()
      .email()
      .required()
      .messages({
        'string.email': 'Please provide a valid email address'
      }),
    password: Joi.string()
      .min(1)
      .max(256)
      .required(),
    mfaCode: Joi.string()
      .length(6)
      .pattern(/^\d+$/)
      .optional(),
    device: Joi.string()
      .max(500) // Increased to accommodate full user agent strings
      .required(),
    ip: Joi.string()
      .ip({ version: ['ipv4', 'ipv6'] })
      .optional() // Server can get IP from req.ip if not provided
  }),

  // Password change
  passwordChange: Joi.object({
    currentPassword: Joi.string()
      .min(1)
      .max(256)
      .required(),
    newPassword: Joi.string()
      .min(12)
      .max(128)
      .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
      .required()
      .messages({
        'string.min': 'Password must be at least 12 characters',
        'string.pattern.base': 'Password must contain uppercase, lowercase, number, and special character'
      }),
    confirmNewPassword: Joi.string()
      .valid(Joi.ref('newPassword'))
      .required()
      .messages({
        'any.only': 'New passwords do not match'
      })
  }),

  // Password reset request
  passwordResetRequest: Joi.object({
    email: Joi.string()
      .email()
      .required()
      .messages({
        'string.email': 'Please provide a valid email address'
      })
  }),

  // Password reset
  passwordReset: Joi.object({
    token: Joi.string()
      .min(10)
      .required(),
    newPassword: Joi.string()
      .min(12)
      .max(128)
      .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
      .required(),
    confirmNewPassword: Joi.string()
      .valid(Joi.ref('newPassword'))
      .required()
      .messages({
        'any.only': 'New passwords do not match'
      })
  }),

  // Generic ID parameter
  idParam: Joi.object({
    id: Joi.string()
      .pattern(/^[0-9a-fA-F]{24}$/)
      .required()
      .messages({
        'string.pattern.base': 'Invalid ID format'
      })
  }),

  // Pagination query
  pagination: Joi.object({
    page: Joi.number()
      .integer()
      .min(1)
      .default(1),
    limit: Joi.number()
      .integer()
      .min(1)
      .max(100)
      .default(20),
    sort: Joi.string()
      .max(50)
      .optional(),
    order: Joi.string()
      .valid('asc', 'desc')
      .default('desc')
  }),

  // Search query
  search: Joi.object({
    q: Joi.string()
      .min(1)
      .max(100)
      .pattern(/^[a-zA-Z0-9\s_-]+$/)
      .optional(),
    page: Joi.number()
      .integer()
      .min(1)
      .default(1),
    limit: Joi.number()
      .integer()
      .min(1)
      .max(100)
      .default(20)
  })
};

/**
 * Validation middleware factory
 */
const validate = (schema, source = 'body') => {
  return (req, res, next) => {
    const dataToValidate = req[source];
    
    const { error, value } = schema.validate(dataToValidate, {
      abortEarly: false,
      stripUnknown: true
    });

    if (error) {
      const details = error.details.map(detail => ({
        field: detail.path.join('.'),
        message: detail.message
      }));

      return next(badRequest('Validation failed', details));
    }

    // Replace with validated (and sanitized) value
    req[source] = value;
    next();
  };
};

/**
 * Validate request body
 */
const validateBody = (schema) => validate(schema, 'body');

/**
 * Validate request query parameters
 */
const validateQuery = (schema) => validate(schema, 'query');

/**
 * Validate URL parameters
 */
const validateParams = (schema) => validate(schema, 'params');

/**
 * Sanitize input to prevent XSS attacks
 */
const sanitizeInput = (obj) => {
  if (!obj || typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeInput(item));
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      // Remove potentially dangerous characters
      sanitized[key] = value
        .trim()
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '') // Remove script tags
        .replace(/<[^>]*>/g, '') // Remove HTML tags
        .replace(/[<>"'&]/g, '') // Remove HTML special characters
        .replace(/javascript:/gi, '') // Remove javascript: protocol
        .replace(/on\w+=/gi, '') // Remove event handlers
        .replace(/[\x00-\x1f\x7f-\x9f]/g, ''); // Remove control characters
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeInput(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
};

/**
 * Sanitize request body middleware
 */
const sanitizeBody = (req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeInput(req.body);
  }
  next();
};

/**
 * SQL injection prevention for string inputs
 */
const preventSQLInjection = (str) => {
  if (typeof str !== 'string') {
    return str;
  }
  
  // Remove SQL keywords and patterns
  return str
    .replace(/\b(SELECT|INSERT|UPDATE|DELETE|DROP|UNION|EXEC|EXECUTE)\b/gi, '')
    .replace(/['";\-\-]/g, '')
    .replace(/\/\*.*?\*\//g, '');
};

/**
 * Rate limiter for brute force protection
 */
const authRateLimiter = new rateLimit.RateLimiterMemory({
  points: 5, // 5 attempts
  duration: 15 * 60, // per 15 minutes
  blockDuration: 15 * 60 // block for 15 minutes
});

/**
 * Brute force protection middleware
 */
const bruteForceProtection = async (req, res, next) => {
  const key = req.ip + ':' + req.path;
  
  try {
    await authRateLimiter.consume(key);
    next();
  } catch (rlRejected) {
    if (rlRejected instanceof Error) {
      throw rlRejected;
    }
    
    const retrySecs = Math.round(rlRejected.msBeforeNext / 1000) || 15;
    
    res.set('Retry-After', retrySecs);
    return next(tooManyRequests('Too many attempts. Please try again later.', {
      retryAfter: retrySecs
    }));
  }
};

/**
 * Validate content type
 */
const validateContentType = (allowedTypes = ['application/json']) => {
  return (req, res, next) => {
    if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
      const contentType = req.get('Content-Type');
      
      if (!contentType || !allowedTypes.some(type => contentType.includes(type))) {
        return res.status(415).json({
          success: false,
          message: 'Unsupported Media Type',
          error: {
            type: 'VALIDATION_ERROR',
            details: `Content-Type must be one of: ${allowedTypes.join(', ')}`
          }
        });
      }
    }
    
    next();
  };
};

/**
 * Validate request size
 */
const validateRequestSize = (maxSize = '10mb') => {
  const units = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };
  const match = maxSize.toLowerCase().match(/^(\d+)(b|kb|mb|gb)?$/);
  const maxBytes = match ? parseInt(match[1]) * units[match[2] || 'b'] : 10 * 1024 * 1024;

  return (req, res, next) => {
    const contentLength = parseInt(req.get('Content-Length'), 10);
    
    if (contentLength && contentLength > maxBytes) {
      return res.status(413).json({
        success: false,
        message: 'Payload too large',
        error: {
          type: 'VALIDATION_ERROR',
          details: `Maximum payload size is ${maxSize}`
        }
      });
    }
    
    next();
  };
};

/**
 * NoSQL injection prevention
 */
const preventNoSQLInjection = (req, res, next) => {
  const checkObject = (obj, path = '') => {
    for (const [key, value] of Object.entries(obj)) {
      const currentPath = path ? `${path}.${key}` : key;
      
      // Check for NoSQL operators
      if (typeof value === 'string') {
        if (value.startsWith('$')) {
          throw new Error(`Suspicious operator detected in ${currentPath}`);
        }
      } else if (typeof value === 'object' && value !== null) {
        if (value.$where || value.$func || value.$eval) {
          throw new Error(`Suspicious NoSQL operation detected in ${currentPath}`);
        }
        checkObject(value, currentPath);
      }
    }
  };

  if (req.body && typeof req.body === 'object') {
    checkObject(req.body);
  }
  
  next();
};

module.exports = {
  Schemas,
  validate,
  validateBody,
  validateQuery,
  validateParams,
  sanitizeInput,
  sanitizeBody,
  preventSQLInjection,
  bruteForceProtection,
  validateContentType,
  validateRequestSize,
  preventNoSQLInjection
};
