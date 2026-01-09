const crypto = require('crypto');

/**
 * Generate a random refresh token
 * @param {number} length - Length of the token in bytes (default: 32)
 * @returns {string} - Randomly generated refresh token
 */
const generateRefreshToken = (length = 32) => {
  try {
    return crypto.randomBytes(length).toString('hex');
  } catch (error) {
    throw new Error(`Refresh token generation failed: ${error.message}`);
  }
};

/**
 * Hash a refresh token using SHA-256
 * @param {string} token - Refresh token to hash
 * @returns {string} - SHA-256 hashed token
 */
const hashRefreshToken = (token) => {
  if (!token || typeof token !== 'string') {
    throw new Error('Token must be a non-empty string');
  }
  
  try {
    return crypto.createHash('sha256').update(token).digest('hex');
  } catch (error) {
    throw new Error(`Refresh token hashing failed: ${error.message}`);
  }
};

/**
 * Generate a refresh token and return both the token and its hash
 * @param {number} length - Length of the token in bytes (default: 32)
 * @returns {Object} - Object containing both the token and its hash
 */
const generateTokenAndHash = (length = 32) => {
  const token = generateRefreshToken(length);
  const hash = hashRefreshToken(token);
  return { token, hash };
};

/**
 * Compare a token with a stored hash
 * @param {string} token - Plain text token
 * @param {string} storedHash - Stored SHA-256 hash
 * @returns {boolean} - True if token matches hash, false otherwise
 */
const compareTokenHash = (token, storedHash) => {
  if (!token || !storedHash) {
    throw new Error('Both token and storedHash are required');
  }
  
  try {
    const hash = hashRefreshToken(token);
    return crypto.timingSafeEqual(
      Buffer.from(hash),
      Buffer.from(storedHash)
    );
  } catch (error) {
    throw new Error(`Token comparison failed: ${error.message}`);
  }
};

/**
 * Validate if a token is expired
 * @param {Date} expiresAt - Expiration date
 * @returns {boolean} - True if token is expired, false otherwise
 */
const isTokenExpired = (expiresAt) => {
  if (!expiresAt) {
    throw new Error('expiresAt date is required');
  }
  
  return new Date() > new Date(expiresAt);
};

module.exports = {
  generateRefreshToken,
  hashRefreshToken,
  generateTokenAndHash,
  compareTokenHash,
  isTokenExpired
};