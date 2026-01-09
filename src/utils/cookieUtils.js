/**
 * Cookie Utility Functions
 * Provides secure cookie handling with proper security flags
 */

/**
 * Get cookie security settings based on environment
 * @param {Object} options - Cookie options
 * @returns {Object} - Configured cookie options
 */
const getCookieOptions = (options = {}) => {
  const isProduction = process.env.NODE_ENV === 'production';
  
  return {
    httpOnly: options.httpOnly !== undefined ? options.httpOnly : true,
    secure: options.secure !== undefined ? options.secure : isProduction,
    sameSite: options.sameSite || (isProduction ? 'strict' : 'lax'),
    maxAge: options.maxAge || 7 * 24 * 60 * 60 * 1000, // 7 days default
    path: options.path || '/',
    domain: options.domain || process.env.COOKIE_DOMAIN || undefined
  };
};

/**
 * Set a secure cookie on the response
 * @param {Object} res - Express response object
 * @param {string} name - Cookie name
 * @param {string} value - Cookie value
 * @param {Object} options - Additional cookie options
 */
const setSecureCookie = (res, name, value, options = {}) => {
  const cookieOptions = getCookieOptions(options);
  res.cookie(name, value, cookieOptions);
};

/**
 * Clear a cookie by name
 * @param {Object} res - Express response object
 * @param {string} name - Cookie name
 * @param {Object} options - Cookie options (should match those used when setting)
 */
const clearCookie = (res, name, options = {}) => {
  const cookieOptions = getCookieOptions(options);
  res.clearCookie(name, cookieOptions);
};

/**
 * Set access token cookie (short-lived)
 * @param {Object} res - Express response object
 * @param {string} token - Access token
 */
const setAccessTokenCookie = (res, token) => {
  setSecureCookie(res, 'access_token', token, {
    maxAge: 15 * 60 * 1000, // 15 minutes
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict'
  });
};

/**
 * Set refresh token cookie (long-lived)
 * @param {Object} res - Express response object
 * @param {string} token - Refresh token
 */
const setRefreshTokenCookie = (res, token) => {
  setSecureCookie(res, 'refresh_token', token, {
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict'
  });
};

/**
 * Clear all auth cookies
 * @param {Object} res - Express response object
 */
const clearAuthCookies = (res) => {
  clearCookie(res, 'access_token');
  clearCookie(res, 'refresh_token');
};

module.exports = {
  getCookieOptions,
  setSecureCookie,
  clearCookie,
  setAccessTokenCookie,
  setRefreshTokenCookie,
  clearAuthCookies
};
