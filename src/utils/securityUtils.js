const Session = require('../models/Session');
const Redis = require('ioredis');
const { logger } = require('./logger');

// Initialize Redis client for token blacklisting
let redisClient = null;

const initRedisClient = () => {
  if (!redisClient && process.env.REDIS_URL) {
    redisClient = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryDelayOnFailover: 100,
      enableReadyCheck: true,
      lazyConnect: true
    });

    redisClient.on('error', (err) => {
      logger.error('Redis client error in securityUtils:', err.message);
    });

    redisClient.on('connect', () => {
      logger.info('Redis client connected for token blacklisting');
    });
  }
  return redisClient;
};

// Get Redis client (lazy initialization)
const getRedisClient = () => {
  if (!redisClient) {
    return initRedisClient();
  }
  return redisClient;
};

/**
 * Blacklist a refresh token (add to Redis set with TTL)
 * @param {string} refreshTokenHash - Hashed refresh token
 * @param {number} ttlSeconds - Time to live in seconds (default: 24 hours)
 */
const blacklistRefreshToken = async (refreshTokenHash, ttlSeconds = 24 * 60 * 60) => {
  try {
    const client = getRedisClient();
    if (client) {
      const key = `blacklist:refresh_token:${refreshTokenHash}`;
      await client.setex(key, ttlSeconds, '1');
      logger.info(`Refresh token blacklisted: ${refreshTokenHash.substring(0, 8)}...`);
    }
  } catch (error) {
    logger.error('Failed to blacklist refresh token:', error.message);
  }
};

/**
 * Check if a refresh token is blacklisted
 * @param {string} refreshTokenHash - Hashed refresh token
 * @returns {Promise<boolean>} - True if blacklisted, false otherwise
 */
const isRefreshTokenBlacklisted = async (refreshTokenHash) => {
  try {
    const client = getRedisClient();
    if (client) {
      const key = `blacklist:refresh_token:${refreshTokenHash}`;
      const result = await client.get(key);
      return result === '1';
    }
    return false;
  } catch (error) {
    logger.error('Failed to check token blacklist:', error.message);
    return false;
  }
};

/**
 * Remove a token from blacklist (for logout)
 * @param {string} refreshTokenHash - Hashed refresh token
 */
const unblacklistRefreshToken = async (refreshTokenHash) => {
  try {
    const client = getRedisClient();
    if (client) {
      const key = `blacklist:refresh_token:${refreshTokenHash}`;
      await client.del(key);
      logger.info(`Refresh token removed from blacklist: ${refreshTokenHash.substring(0, 8)}...`);
    }
  } catch (error) {
    logger.error('Failed to unblacklist refresh token:', error.message);
  }
};

/**
 * Detect token reuse by checking if the same token was used more than once
 * Also checks the Redis blacklist
 * @param {string} refreshTokenHash - Hashed refresh token
 * @returns {Promise<boolean>} - True if token was reused, false otherwise
 */
const detectTokenReuse = async (refreshTokenHash) => {
  try {
    // Check if token is blacklisted (indicates it was already used)
    const isBlacklisted = await isRefreshTokenBlacklisted(refreshTokenHash);
    if (isBlacklisted) {
      return true;
    }

    // Find all sessions with the same refresh token hash
    const sessions = await Session.find({ refresh_token_hash: refreshTokenHash });
    
    // If more than one session has the same hash, it indicates potential reuse
    return sessions.length > 1;
  } catch (error) {
    throw new Error(`Token reuse detection failed: ${error.message}`);
  }
};

/**
 * Revoke all sessions for a user that match a specific IP address
 * @param {string} userId - User ID
 * @param {string} ip - IP address to match
 * @returns {Promise<number>} - Number of sessions revoked
 */
const revokeSessionsByIP = async (userId, ip) => {
  try {
    const result = await Session.updateMany(
      { 
        user_id: userId, 
        ip: ip,
        status: 'active'
      },
      { 
        status: 'revoked',
        $set: {
          'metadata.revokedAt': new Date(),
          'metadata.revokedReason': 'ip_mismatch'
        }
      }
    );
    
    return result.modifiedCount;
  } catch (error) {
    throw new Error(`Revoking sessions by IP failed: ${error.message}`);
  }
};

/**
 * Revoke all sessions for a user that match a specific device
 * @param {string} userId - User ID
 * @param {string} device - Device identifier to match
 * @returns {Promise<number>} - Number of sessions revoked
 */
const revokeSessionsByDevice = async (userId, device) => {
  try {
    const result = await Session.updateMany(
      { 
        user_id: userId, 
        device: device,
        status: 'active'
      },
      { 
        status: 'revoked',
        $set: {
          'metadata.revokedAt': new Date(),
          'metadata.revokedReason': 'device_mismatch'
        }
      }
    );
    
    return result.modifiedCount;
  } catch (error) {
    throw new Error(`Revoking sessions by device failed: ${error.message}`);
  }
};

/**
 * Clean up expired sessions (this is also handled by MongoDB TTL indexes)
 * @returns {Promise<number>} - Number of sessions cleaned up
 */
const cleanupExpiredSessions = async () => {
  try {
    const now = new Date();
    const result = await Session.deleteMany({
      expires_at: { $lt: now },
      status: 'active'
    });
    
    return result.deletedCount;
  } catch (error) {
    throw new Error(`Session cleanup failed: ${error.message}`);
  }
};

/**
 * Get active session count for a user
 * @param {string} userId - User ID
 * @returns {Promise<number>} - Number of active sessions
 */
const getActiveSessionCount = async (userId) => {
  try {
    const count = await Session.countDocuments({
      user_id: userId,
      status: 'active'
    });
    
    return count;
  } catch (error) {
    throw new Error(`Getting session count failed: ${error.message}`);
  }
};

/**
 * Check if a session exists and is valid
 * @param {string} sessionId - Session ID
 * @returns {Promise<boolean>} - True if session is valid, false otherwise
 */
const isSessionValid = async (sessionId) => {
  try {
    const session = await Session.findById(sessionId);
    
    if (!session || session.status !== 'active') {
      return false;
    }
    
    // Check if session is expired
    if (session.expires_at < new Date()) {
      // Mark as revoked if expired
      session.status = 'revoked';
      await session.save();
      return false;
    }
    
    return true;
  } catch (error) {
    throw new Error(`Session validation failed: ${error.message}`);
  }
};

/**
 * Revoke all sessions for a user (except current)
 * @param {string} userId - User ID
 * @param {string} currentSessionId - Current session ID to keep
 * @param {string} reason - Reason for revocation
 * @returns {Promise<number>} - Number of sessions revoked
 */
const revokeOtherSessions = async (userId, currentSessionId, reason = 'new_login') => {
  try {
    const result = await Session.updateMany(
      {
        user_id: userId,
        _id: { $ne: currentSessionId },
        status: 'active'
      },
      {
        status: 'revoked',
        $set: {
          'metadata.revokedAt': new Date(),
          'metadata.revokedReason': reason
        }
      }
    );
    
    return result.modifiedCount;
  } catch (error) {
    throw new Error(`Revoking other sessions failed: ${error.message}`);
  }
};

module.exports = {
  initRedisClient,
  getRedisClient,
  blacklistRefreshToken,
  isRefreshTokenBlacklisted,
  unblacklistRefreshToken,
  detectTokenReuse,
  revokeSessionsByIP,
  revokeSessionsByDevice,
  cleanupExpiredSessions,
  getActiveSessionCount,
  isSessionValid,
  revokeOtherSessions
};
