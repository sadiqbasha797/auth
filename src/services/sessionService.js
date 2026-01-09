/**
 * Enhanced Session Service
 * Provides advanced session management with cleanup, timeout handling, and security features
 */

const Session = require('../models/Session');
const User = require('../models/User');
const { logger } = require('../utils/logger');

// Configuration
const SESSION_TIMEOUT_MS = parseInt(process.env.SESSION_TIMEOUT_MS) || 30 * 60 * 1000; // 30 minutes
const ABSOLUTE_TIMEOUT_MS = parseInt(process.env.ABSOLUTE_TIMEOUT_MS) || 24 * 60 * 60 * 1000; // 24 hours
const CLEANUP_INTERVAL_MS = parseInt(process.env.CLEANUP_INTERVAL_MS) || 5 * 60 * 1000; // 5 minutes
const IDLE_TIMEOUT_MS = parseInt(process.env.IDLE_TIMEOUT_MS) || 15 * 60 * 1000; // 15 minutes inactive

let cleanupInterval = null;

/**
 * Initialize session cleanup scheduler
 */
const initSessionCleanup = () => {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
  }
  
  cleanupInterval = setInterval(async () => {
    try {
      await cleanupExpiredSessions();
      await cleanupIdleSessions();
    } catch (error) {
      logger.error('Session cleanup error:', error.message);
    }
  }, CLEANUP_INTERVAL_MS);
  
  logger.info(`Session cleanup scheduled every ${CLEANUP_INTERVAL_MS / 1000} seconds`);
  
  // Run initial cleanup
  cleanupExpiredSessions().catch(error => {
    logger.error('Initial session cleanup failed:', error.message);
  });
};

/**
 * Stop session cleanup scheduler
 */
const stopSessionCleanup = () => {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
    logger.info('Session cleanup scheduler stopped');
  }
};

/**
 * Create a new session
 */
const createSession = async (userId, device, ip, metadata = {}) => {
  const expiresAt = new Date(Date.now() + ABSOLUTE_TIMEOUT_MS);
  
  const session = new Session({
    user_id: userId,
    refresh_token_hash: metadata.refreshTokenHash || '',
    device: sanitizeDevice(device),
    ip: sanitizeIp(ip),
    status: 'active',
    expires_at: expiresAt,
    last_used_at: new Date(),
    last_activity_at: new Date(),
    metadata: {
      userAgent: metadata.userAgent || '',
      ...metadata
    }
  });
  
  await session.save();
  
  logger.info(`Session created for user ${userId}`);
  
  return session;
};

/**
 * Validate session with timeout checking
 */
const validateSession = async (sessionId) => {
  const session = await Session.findById(sessionId).populate('user_id');
  
  if (!session) {
    return { valid: false, reason: 'Session not found' };
  }
  
  if (session.status !== 'active') {
    return { valid: false, reason: 'Session is not active' };
  }
  
  // Check absolute timeout
  if (new Date() > session.expires_at) {
    await revokeSession(sessionId, 'expired');
    return { valid: false, reason: 'Session has expired' };
  }
  
  // Check idle timeout
  const idleTime = Date.now() - new Date(session.last_activity_at).getTime();
  if (idleTime > IDLE_TIMEOUT_MS) {
    await revokeSession(sessionId, 'idle_timeout');
    return { valid: false, reason: 'Session idle timeout exceeded' };
  }
  
  // Update last activity
  session.last_activity_at = new Date();
  session.last_used_at = new Date();
  await session.save();
  
  return {
    valid: true,
    session: {
      id: session._id,
      userId: session.user_id._id,
      device: session.device,
      ip: session.ip,
      createdAt: session.createdAt,
      lastActivity: session.last_activity_at
    }
  };
};

/**
 * Update session activity timestamp
 */
const updateSessionActivity = async (sessionId) => {
  try {
    await Session.findByIdAndUpdate(sessionId, {
      last_activity_at: new Date(),
      last_used_at: new Date()
    });
  } catch (error) {
    logger.error('Failed to update session activity:', error.message);
  }
};

/**
 * Clean up expired sessions
 */
const cleanupExpiredSessions = async () => {
  const result = await Session.deleteMany({
    expires_at: { $lt: new Date() },
    status: 'active'
  });
  
  if (result.deletedCount > 0) {
    logger.info(`Cleaned up ${result.deletedCount} expired sessions`);
  }
  
  return result.deletedCount;
};

/**
 * Clean up idle sessions
 */
const cleanupIdleSessions = async () => {
  const idleCutoff = new Date(Date.now() - IDLE_TIMEOUT_MS);
  
  const result = await Session.updateMany(
    {
      last_activity_at: { $lt: idleCutoff },
      status: 'active'
    },
    {
      status: 'idle_timeout'
    }
  );
  
  if (result.modifiedCount > 0) {
    logger.info(`Marked ${result.modifiedCount} sessions as idle_timeout`);
  }
  
  return result.modifiedCount;
};

/**
 * Revoke a single session
 */
const revokeSession = async (sessionId, reason = 'manual') => {
  const session = await Session.findById(sessionId);
  
  if (!session) {
    return false;
  }
  
  session.status = 'revoked';
  session.metadata = session.metadata || {};
  session.metadata.revokedAt = new Date();
  session.metadata.revokedReason = reason;
  
  await session.save();
  
  logger.info(`Session ${sessionId} revoked: ${reason}`);
  
  return true;
};

/**
 * Revoke all sessions for a user
 */
const revokeAllUserSessions = async (userId, reason = 'force_logout') => {
  const result = await Session.updateMany(
    {
      user_id: userId,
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
  
  logger.info(`Revoked ${result.modifiedCount} sessions for user ${userId}`);
  
  return result.modifiedCount;
};

/**
 * Revoke sessions on same device
 */
const revokeDeviceSessions = async (userId, device, reason = 'new_login') => {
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
        'metadata.revokedReason': reason
      }
    }
  );
  
  logger.info(`Revoked ${result.modifiedCount} sessions for user ${userId} on device ${device}`);
  
  return result.modifiedCount;
};

/**
 * Revoke sessions on same IP
 */
const revokeIPSessions = async (userId, ip, reason = 'security') => {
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
        'metadata.revokedReason': reason
      }
    }
  );
  
  logger.info(`Revoked ${result.modifiedCount} sessions for user ${userId} from IP ${ip}`);
  
  return result.modifiedCount;
};

/**
 * Get active sessions for a user
 */
const getUserSessions = async (userId) => {
  const sessions = await Session.find({
    user_id: userId,
    status: 'active'
  }).sort({ createdAt: -1 });
  
  return sessions.map(session => ({
    id: session._id,
    device: session.device,
    ip: session.ip,
    createdAt: session.createdAt,
    lastActivity: session.last_activity_at,
    expiresAt: session.expires_at
  }));
};

/**
 * Get session count for a user
 */
const getUserSessionCount = async (userId) => {
  return Session.countDocuments({
    user_id: userId,
    status: 'active'
  });
};

/**
 * Check if user has maximum sessions
 */
const hasMaxSessions = async (userId, maxSessions = 10) => {
  const count = await getUserSessionCount(userId);
  return count >= maxSessions;
};

/**
 * Extend session expiration
 */
const extendSession = async (sessionId, additionalMs = ABSOLUTE_TIMEOUT_MS) => {
  const session = await Session.findById(sessionId);
  
  if (!session || session.status !== 'active') {
    return false;
  }
  
  session.expires_at = new Date(Date.now() + additionalMs);
  await session.save();
  
  logger.info(`Extended session ${sessionId} until ${session.expires_at}`);
  
  return true;
};

/**
 * Sanitize device string
 */
const sanitizeDevice = (device) => {
  if (typeof device !== 'string') {
    return 'Unknown';
  }
  return device.substring(0, 100).trim();
};

/**
 * Sanitize IP address
 */
const sanitizeIp = (ip) => {
  if (typeof ip !== 'string') {
    return '0.0.0.0';
  }
  // Basic IP validation and sanitization
  return ip.trim().substring(0, 45);
};

/**
 * Get session statistics
 */
const getSessionStats = async () => {
  const stats = await Session.aggregate([
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 }
      }
    }
  ]);
  
  const statusCounts = {};
  stats.forEach(s => {
    statusCounts[s._id] = s.count;
  });
  
  return {
    active: statusCounts.active || 0,
    revoked: statusCounts.revoked || 0,
    idle_timeout: statusCounts.idle_timeout || 0,
    total: (statusCounts.active || 0) + (statusCounts.revoked || 0) + (statusCounts.idle_timeout || 0)
  };
};

module.exports = {
  initSessionCleanup,
  stopSessionCleanup,
  createSession,
  validateSession,
  updateSessionActivity,
  cleanupExpiredSessions,
  cleanupIdleSessions,
  revokeSession,
  revokeAllUserSessions,
  revokeDeviceSessions,
  revokeIPSessions,
  getUserSessions,
  getUserSessionCount,
  hasMaxSessions,
  extendSession,
  getSessionStats,
  SESSION_TIMEOUT_MS,
  ABSOLUTE_TIMEOUT_MS,
  IDLE_TIMEOUT_MS
};
