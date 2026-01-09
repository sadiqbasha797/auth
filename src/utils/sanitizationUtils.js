/**
 * Input sanitization utilities for security
 */

// Simple HTML entity encoding to prevent XSS
const encodeHtml = (str) => {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
};

// Basic email validation
const isValidEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

// Basic IP validation
const isValidIP = (ip) => {
  const ipRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  return ipRegex.test(ip);
};

/**
 * Sanitize string input to prevent XSS attacks
 * @param {string} input - Input string to sanitize
 * @returns {string} - Sanitized string
 */
const sanitizeString = (input) => {
  if (typeof input !== 'string') {
    return '';
  }
  // Remove potentially dangerous characters and trim
  return input.trim()
    .replace(/[<>"'&]/g, '') // Remove HTML special characters
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ''); // Remove control characters
};

/**
 * Sanitize HTML content (basic whitelist approach)
 * @param {string} html - HTML content to sanitize
 * @returns {string} - Sanitized HTML
 */
const sanitizeHtml = (html) => {
  if (typeof html !== 'string') {
    return '';
  }
  // Basic HTML sanitization - remove script tags and dangerous attributes
  return html
    .replace(/<script[^>]*>.*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, (match) => {
      // Allow only basic formatting tags
      if (/^<(b|i|em|strong|a)(\s[^>]*)?>$/.test(match.toLowerCase())) {
        return match;
      }
      return '';
    })
    .replace(/on\w+="[^"]*"/gi, '') // Remove event handlers
    .replace(/javascript:/gi, ''); // Remove javascript: protocols
};

/**
 * Validate and sanitize email
 * @param {string} email - Email to validate and sanitize
 * @returns {string} - Validated and sanitized email
 */
const sanitizeEmail = (email) => {
  if (typeof email !== 'string') {
    throw new Error('Email must be a string');
  }
  const sanitized = email.trim().toLowerCase();
  if (!isValidEmail(sanitized)) {
    throw new Error('Invalid email format');
  }
  return sanitized;
};

/**
 * Validate and sanitize username
 * @param {string} username - Username to validate and sanitize
 * @returns {string} - Validated and sanitized username
 */
const sanitizeUsername = (username) => {
  if (typeof username !== 'string') {
    throw new Error('Username must be a string');
  }
  const sanitized = username.trim();
  if (sanitized.length < 3 || sanitized.length > 30) {
    throw new Error('Username must be between 3 and 30 characters');
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(sanitized)) {
    throw new Error('Username can only contain letters, numbers, underscores, and hyphens');
  }
  return sanitized;
};

/**
 * Validate and sanitize device info
 * @param {string} device - Device info to validate and sanitize
 * @returns {string} - Validated and sanitized device info
 */
const sanitizeDevice = (device) => {
  if (typeof device !== 'string') {
    throw new Error('Device must be a string');
  }
  const sanitized = device.trim();
  if (sanitized.length > 100) {
    throw new Error('Device info too long');
  }
  return sanitized;
};

/**
 * Validate and sanitize IP address
 * @param {string} ip - IP address to validate
 * @returns {string} - Validated IP address
 */
const sanitizeIp = (ip) => {
  if (typeof ip !== 'string') {
    throw new Error('IP must be a string');
  }
  const sanitized = ip.trim();
  if (!isValidIP(sanitized)) {
    throw new Error('Invalid IP address format');
  }
  return sanitized;
};

/**
 * Sanitize object with multiple fields
 * @param {Object} obj - Object to sanitize
 * @param {Object} schema - Schema defining how to sanitize each field
 * @returns {Object} - Sanitized object
 */
const sanitizeObject = (obj, schema) => {
  if (!obj || typeof obj !== 'object') {
    throw new Error('Object is required');
  }
  
  const sanitized = {};
  
  for (const [key, value] of Object.entries(obj)) {
    if (schema[key]) {
      try {
        switch (schema[key]) {
          case 'string':
            sanitized[key] = sanitizeString(value);
            break;
          case 'email':
            sanitized[key] = sanitizeEmail(value);
            break;
          case 'username':
            sanitized[key] = sanitizeUsername(value);
            break;
          case 'device':
            sanitized[key] = sanitizeDevice(value);
            break;
          case 'ip':
            sanitized[key] = sanitizeIp(value);
            break;
          case 'html':
            sanitized[key] = sanitizeHtml(value);
            break;
          default:
            sanitized[key] = typeof value === 'string' ? sanitizeString(value) : value;
        }
      } catch (error) {
        throw new Error(`Validation failed for ${key}: ${error.message}`);
      }
    } else {
      // Unknown field, sanitize as string if it's a string
      sanitized[key] = typeof value === 'string' ? sanitizeString(value) : value;
    }
  }
  
  return sanitized;
};

module.exports = {
  sanitizeString,
  sanitizeHtml,
  sanitizeEmail,
  sanitizeUsername,
  sanitizeDevice,
  sanitizeIp,
  sanitizeObject
};