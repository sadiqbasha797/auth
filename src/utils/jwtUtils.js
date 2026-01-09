const jwt = require('jsonwebtoken');

/**
 * Generate an access token (JWT)
 * @param {Object} payload - Data to include in the token
 * @param {string} secret - JWT secret key
 * @param {string} expiresIn - Token expiration time (e.g., '15m', '1h')
 * @returns {string} - Signed JWT token
 */
const generateAccessToken = (payload, secret, expiresIn = '15m') => {
  if (!payload || !secret) {
    throw new Error('Payload and secret are required');
  }

  try {
    return jwt.sign(payload, secret, { expiresIn });
  } catch (error) {
    throw new Error(`Access token generation failed: ${error.message}`);
  }
};

/**
 * Verify an access token (JWT)
 * @param {string} token - JWT token to verify
 * @param {string} secret - JWT secret key
 * @returns {Object} - Decoded token payload
 */
const verifyAccessToken = (token, secret) => {
  if (!token || !secret) {
    throw new Error('Token and secret are required');
  }

  try {
    return jwt.verify(token, secret);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('Access token has expired');
    } else if (error.name === 'JsonWebTokenError') {
      throw new Error('Invalid access token');
    } else {
      throw new Error(`Access token verification failed: ${error.message}`);
    }
  }
};

/**
 * Decode an access token without verification (use carefully)
 * @param {string} token - JWT token to decode
 * @returns {Object} - Decoded token payload
 */
const decodeAccessToken = (token) => {
  if (!token) {
    throw new Error('Token is required');
  }

  try {
    return jwt.decode(token);
  } catch (error) {
    throw new Error(`Access token decode failed: ${error.message}`);
  }
};

module.exports = {
  generateAccessToken,
  verifyAccessToken,
  decodeAccessToken
};