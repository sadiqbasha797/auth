/**
 * Input validation middleware
 * Provides reusable validation schemas and middleware for all routes
 */

const Joi = require('joi');
const { badRequest } = require('./errorHandler');

/**
 * Common validation schemas
 */
const Schemas = {
  // User registration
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
      .min(8)
      .max(128)
      .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
      .required()
      .messages({
        'string.min': 'Password must be at least 8 characters',
        'string.pattern.base': 'Password must contain uppercase, lowercase, number, and special character'
      }),
    device: Joi.string()
      .max(100)
      .required(),
    ip: Joi.string()
      .ip({ version: ['ipv4', 'ipv6'] })
      .required()
  }),

  // User login
  login: Joi.object({
    email: Joi.string()
      .email()
      .required()
      .messages({
        'string.email': 'Please provide a valid email address'
      }),
    password: Joi.string()
      .min(1)
      .required(),
    device: Joi.string()
      .max(100)
      .required(),
    ip: Joi.string()
      .ip({ version: ['ipv4', 'ipv6'] })
      .required()
  }),

  // Token refresh
  refresh: Joi.object({
    refresh_token: Joi.string()
      .min(10)
      .required()
      .messages({
        'string.min': 'Invalid refresh token format'
      })
  }),

  // Logout
  logout: Joi.object({
    session_id: Joi.string()
      .pattern(/^[0-9a-fA-F]{24}$/)
      .required()
      .messages({
        'string.pattern.base': 'Invalid session ID format'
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
      .optional(),
    order: Joi.string()
      .valid('asc', 'desc')
      .default('desc')
  }),

  // Page in registry
  pageRegistry: Joi.object({
    key: Joi.string()
      .min(1)
      .max(100)
      .pattern(/^[a-zA-Z0-9_-]+$/)
      .required(),
    description: Joi.string()
      .max(500)
      .optional()
  }),

  // Element in registry
  elementRegistry: Joi.object({
    page_id: Joi.string()
      .pattern(/^[0-9a-fA-F]{24}$/)
      .required(),
    key: Joi.string()
      .min(1)
      .max(100)
      .pattern(/^[a-zA-Z0-9_-]+$/)
      .required(),
    description: Joi.string()
      .max(500)
      .optional()
  }),

  // Role creation/update
  role: Joi.object({
    name: Joi.string()
      .min(1)
      .max(50)
      .required(),
    description: Joi.string()
      .max(500)
      .optional(),
    permissions: Joi.object({
      pages: Joi.array()
        .items(Joi.object({
          page_id: Joi.string()
            .pattern(/^[0-9a-fA-F]{24}$/),
          access: Joi.boolean(),
          elements: Joi.array()
            .items(Joi.string().pattern(/^[0-9a-fA-F]{24}$/))
        }))
        .optional()
    }).optional()
  }),

  // Grant page access
  grantPageAccess: Joi.object({
    user_id: Joi.string()
      .pattern(/^[0-9a-fA-F]{24}$/)
      .required(),
    page_id: Joi.string()
      .pattern(/^[0-9a-fA-F]{24}$/)
      .required()
  }),

  // Grant element access
  grantElementAccess: Joi.object({
    user_id: Joi.string()
      .pattern(/^[0-9a-fA-F]{24}$/)
      .required(),
    page_id: Joi.string()
      .pattern(/^[0-9a-fA-F]{24}$/)
      .required(),
    element_ids: Joi.array()
      .items(Joi.string().pattern(/^[0-9a-fA-F]{24}$/))
      .min(1)
      .required()
  })
};

/**
 * Validation middleware factory
 * @param {Object} schema - Joi validation schema
 * @param {string} source - Source of data to validate (body, query, params)
 * @returns {Function} - Express middleware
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
 * @param {Object} schema - Joi schema
 * @returns {Function} - Express middleware
 */
const validateBody = (schema) => validate(schema, 'body');

/**
 * Validate request query parameters
 * @param {Object} schema - Joi schema
 * @returns {Function} - Express middleware
 */
const validateQuery = (schema) => validate(schema, 'query');

/**
 * Validate URL parameters
 * @param {Object} schema - Joi schema
 * @returns {Function} - Express middleware
 */
const validateParams = (schema) => validate(schema, 'params');

/**
 * Sanitize input to prevent XSS attacks
 * @param {Object} obj - Object to sanitize
 * @returns {Object} - Sanitized object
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
        .replace(/[<>"'&]/g, '')
        .replace(/[\x00-\x1f\x7f-\x9f]/g, '');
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
 * Maximum payload size validation
 */
const validatePayloadSize = (maxSize = '10mb') => {
  return (req, res, next) => {
    const contentLength = parseInt(req.get('Content-Length'), 10);
    
    if (contentLength) {
      const maxBytes = parseSize(maxSize);
      if (contentLength > maxBytes) {
        return res.status(413).json({
          success: false,
          message: 'Payload too large',
          error: {
            type: 'VALIDATION_ERROR',
            details: `Maximum payload size is ${maxSize}`
          }
        });
      }
    }
    
    next();
  };
};

/**
 * Parse size string to bytes
 * @param {string} size - Size string (e.g., '10mb', '1gb')
 * @returns {number} - Size in bytes
 */
const parseSize = (size) => {
  const units = {
    b: 1,
    kb: 1024,
    mb: 1024 ** 2,
    gb: 1024 ** 3
  };

  const match = size.toLowerCase().match(/^(\d+)(b|kb|mb|gb)?$/);
  if (!match) {
    return 10 * 1024 * 1024; // Default 10MB
  }

  const value = parseInt(match[1], 10);
  const unit = match[2] || 'b';
  return value * units[unit];
};

/**
 * Content-Type validation middleware
 * Ensures proper content type for JSON requests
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
 * NoSQL injection prevention middleware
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
  sanitizeBody,
  validatePayloadSize,
  validateContentType,
  sanitizeInput,
  preventNoSQLInjection
};
