/**
 * CSRF Protection Middleware
 * Implements token-based CSRF protection for state-changing requests
 */

const crypto = require('crypto');

/**
 * Generate a CSRF token
 * @returns {string} - Random CSRF token
 */
const generateCsrfToken = () => {
  return crypto.randomBytes(32).toString('hex');
};

/**
 * Middleware to check CSRF token for state-changing requests
 * Excludes GET, HEAD, OPTIONS requests
 */
const csrfProtection = (options = {}) => {
  const {
    ignoredMethods = ['GET', 'HEAD', 'OPTIONS'],
    tokenHeader = 'x-csrf-token',
    cookieName = 'csrf_token'
  } = options;

  return (req, res, next) => {
    // Skip CSRF check for safe methods
    if (ignoredMethods.includes(req.method)) {
      return next();
    }

    // Get token from header or cookie
    const csrfToken = req.headers[tokenHeader] || req.cookies[cookieName];

    if (!csrfToken) {
      return res.status(403).json({
        success: false,
        message: 'CSRF token missing'
      });
    }

    // Get the stored token from session or cookie
    const storedToken = req.cookies[cookieName];

    if (!storedToken) {
      return res.status(403).json({
        success: false,
        message: 'CSRF token not found in session'
      });
    }

    // Use timing-safe comparison to prevent timing attacks
    try {
      if (!crypto.timingSafeEqual(
        Buffer.from(csrfToken),
        Buffer.from(storedToken)
      )) {
        return res.status(403).json({
          success: false,
          message: 'Invalid CSRF token'
        });
      }
    } catch (error) {
      return res.status(403).json({
        success: false,
        message: 'Invalid CSRF token format'
      });
    }

    next();
  };
};

/**
 * Middleware to inject CSRF token into response
 * Should be called after authentication
 */
const injectCsrfToken = (req, res, next) => {
  // Generate and set CSRF token if not already present
  if (!req.cookies || !req.cookies.csrf_token) {
    const token = generateCsrfToken();
    res.cookie('csrf_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    });
    res.locals.csrfToken = token;
  } else {
    res.locals.csrfToken = req.cookies.csrf_token;
  }

  next();
};

module.exports = {
  generateCsrfToken,
  csrfProtection,
  injectCsrfToken
};
