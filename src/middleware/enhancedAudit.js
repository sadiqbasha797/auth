/**
 * Enhanced Audit Middleware
 * Comprehensive audit trail for all admin actions and security events
 */

const AuditLog = require('../models/AuditLog');
const { logger } = require('../utils/logger');

// Audit action types
const AuditActions = {
  // Authentication
  AUTH_LOGIN: 'auth.login',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_LOGIN_FAILED: 'auth.login_failed',
  AUTH_PASSWORD_CHANGE: 'auth.password_change',
  AUTH_PASSWORD_RESET: 'auth.password_reset',
  AUTH_TOKEN_REFRESH: 'auth.token_refresh',
  AUTH_SESSION_REVOKED: 'auth.session_revoked',
  
  // User Management
  USER_CREATE: 'user.create',
  USER_UPDATE: 'user.update',
  USER_DELETE: 'user.delete',
  USER_DISABLE: 'user.disable',
  USER_ENABLE: 'user.enable',
  USER_ROLE_CHANGE: 'user.role_change',
  
  // Role Management
  ROLE_CREATE: 'role.create',
  ROLE_UPDATE: 'role.update',
  ROLE_DELETE: 'role.delete',
  ROLE_PERMISSION_CHANGE: 'role.permission_change',
  
  // Authorization
  PERMISSION_GRANT: 'permission.grant',
  PERMISSION_REVOKE: 'permission.revoke',
  PAGE_ACCESS_CHANGE: 'page.access_change',
  ELEMENT_ACCESS_CHANGE: 'element.access_change',
  
  // System
  SYSTEM_CONFIG_CHANGE: 'system.config_change',
  BACKUP_CREATE: 'system.backup',
  BACKUP_RESTORE: 'system.restore',
  MIGRATION_RUN: 'system.migration',
  
  // Security
  SECURITY_SUSPICIOUS_ACTIVITY: 'security.suspicious_activity',
  SECURITY_BRUTE_FORCE: 'security.brute_force',
  SECURITY_SESSION_HIJACK: 'security.session_hijack',
  SECURITY_IP_BLOCK: 'security.ip_block',
  
  // Admin Actions
  ADMIN_ACTION: 'admin.action',
  ADMIN_AUDIT_VIEW: 'admin.audit_view',
  ADMIN_USER_IMPERSONATE: 'admin.impersonate'
};

// Severity levels
const SeverityLevels = {
  INFO: 'info',
  WARNING: 'warning',
  CRITICAL: 'critical',
  EMERGENCY: 'emergency'
};

/**
 * Get client IP address
 */
const getClientIP = (req) => {
  return req.ip || 
         req.connection?.remoteAddress || 
         req.socket?.remoteAddress || 
         (req.connection?.socket ? req.connection.socket.remoteAddress : null) ||
         req.headers['x-forwarded-for']?.split(',')[0] ||
         'unknown';
};

/**
 * Get severity level for an action
 */
const getSeverityForAction = (action) => {
  const criticalActions = [
    'system.config_change',
    'system.backup',
    'system.restore',
    'system.migration',
    'admin.impersonate',
    'security.session_hijack'
  ];
  
  const warningActions = [
    'auth.login_failed',
    'user.delete',
    'role.delete',
    'permission.revoke',
    'security.brute_force'
  ];
  
  if (criticalActions.includes(action)) {
    return SeverityLevels.CRITICAL;
  }
  
  if (warningActions.includes(action)) {
    return SeverityLevels.WARNING;
  }
  
  return SeverityLevels.INFO;
};

/**
 * Create audit log entry
 */
const createAuditLog = async (options) => {
  const {
    actor_id,
    action,
    target_user_id = null,
    target_resource_id = null,
    target_resource_type = null,
    ip,
    user_agent,
    request_method,
    request_path,
    success = true,
    status_code = 200,
    severity = null,
    metadata = {},
    details = {}
  } = options;
  
  try {
    const auditEntry = new AuditLog({
      actor_id,
      action,
      target_user_id,
      target_resource_id,
      target_resource_type,
      ip,
      user_agent,
      request_method,
      request_path,
      success,
      status_code,
      severity: severity || getSeverityForAction(action),
      metadata: {
        ...metadata,
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV || 'development'
      },
      details
    });
    
    await auditEntry.save();
    
    // Log critical actions to console
    if (auditEntry.severity === SeverityLevels.CRITICAL || 
        auditEntry.severity === SeverityLevels.EMERGENCY) {
      logger.warn('Critical audit event', {
        action: auditEntry.action,
        actor_id: auditEntry.actor_id,
        ip: auditEntry.ip,
        severity: auditEntry.severity
      });
    }
    
    return auditEntry;
  } catch (error) {
    logger.error('Failed to create audit log:', error.message);
    // Don't throw - audit logging should not break the application
    return null;
  }
};

/**
 * Audit middleware factory for automatic request logging
 */
const auditMiddleware = (action, options = {}) => {
  const {
    includeRequestBody = false,
    includeResponseBody = false,
    sensitiveFields = ['password', 'token', 'refresh_token', 'secret', 'api_key', 'authorization'],
    skipOnSuccess = false
  } = options;
  
  return async (req, res, next) => {
    const startTime = Date.now();
    
    // Capture original response methods
    const originalSend = res.send;
    let responseBody = null;
    
    res.send = function (body) {
      responseBody = body;
      return originalSend.call(this, body);
    };
    
    // Continue to next middleware
    next();
    
    // Log after response
    res.on('finish', async () => {
      // Skip if configured
      if (skipOnSuccess && res.statusCode < 400) {
        return;
      }
      
      const duration = Date.now() - startTime;
      
      // Prepare sanitized request data
      let requestData = null;
      if (includeRequestBody && req.body) {
        requestData = { ...req.body };
        sensitiveFields.forEach(field => {
          if (requestData[field]) {
            requestData[field] = '[REDACTED]';
          }
        });
      }
      
      // Prepare sanitized response data
      let responseData = null;
      if (includeResponseBody && responseBody) {
        try {
          responseData = JSON.parse(responseBody);
          sensitiveFields.forEach(field => {
            if (responseData.data?.[field]) {
              responseData.data[field] = '[REDACTED]';
            }
          });
        } catch {
          responseData = '[NON-JSON RESPONSE]';
        }
      }
      
      await createAuditLog({
        actor_id: req.user?.id || req.tokenData?.sub || null,
        action,
        target_user_id: req.body?.user_id || req.params?.userId || null,
        target_resource_id: req.params?.id || null,
        ip: getClientIP(req),
        user_agent: req.get('User-Agent'),
        request_method: req.method,
        request_path: req.path,
        success: res.statusCode >= 200 && res.statusCode < 400,
        status_code: res.statusCode,
        metadata: {
          duration,
          request_id: req.headers['x-request-id'],
          ...req.metadata
        },
        details: {
          requestData,
          responseData
        }
      });
    });
  };
};

/**
 * Log authentication event
 */
const logAuthEvent = async (req, action, success, details = {}) => {
  await createAuditLog({
    actor_id: req.user?.id || req.body?.email || null,
    action: AuditActions[action] || `auth.${action}`,
    ip: getClientIP(req),
    user_agent: req.get('User-Agent'),
    success,
    metadata: {
      ...details,
      email: req.body?.email ? '[MASKED]' : undefined,
      device: req.body?.device
    }
  });
};

/**
 * Log admin action
 */
const logAdminAction = async (req, action, targetId, details = {}) => {
  await createAuditLog({
    actor_id: req.user?.id,
    action: AuditActions[action] || `admin.${action}`,
    target_user_id: targetId,
    ip: getClientIP(req),
    user_agent: req.get('User-Agent'),
    request_method: req.method,
    request_path: req.path,
    severity: SeverityLevels.WARNING,
    metadata: {
      ...details,
      admin_email: req.user?.email ? '[MASKED]' : undefined
    }
  });
};

/**
 * Log security event
 */
const logSecurityEvent = async (req, event, success, details = {}) => {
  await createAuditLog({
    actor_id: req.user?.id || null,
    action: AuditActions[event] || `security.${event}`,
    ip: getClientIP(req),
    user_agent: req.get('User-Agent'),
    success,
    severity: getSeverityForAction(`security.${event}`),
    metadata: {
      ...details,
      timestamp: new Date().toISOString()
    }
  });
};

/**
 * Get audit logs with filters
 */
const getAuditLogs = async (filters = {}) => {
  const {
    actor_id,
    target_user_id,
    action,
    startDate,
    endDate,
    severity,
    success,
    page = 1,
    limit = 50
  } = filters;
  
  const query = {};
  
  if (actor_id) query.actor_id = actor_id;
  if (target_user_id) query.target_user_id = target_user_id;
  if (action) query.action = action;
  if (severity) query.severity = severity;
  if (success !== undefined) query.success = success;
  
  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = new Date(startDate);
    if (endDate) query.createdAt.$lte = new Date(endDate);
  }
  
  const [logs, total] = await Promise.all([
    AuditLog.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('actor_id', 'username email')
      .populate('target_user_id', 'username email'),
    AuditLog.countDocuments(query)
  ]);
  
  return {
    logs,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit)
    }
  };
};

/**
 * Get security events summary
 */
const getSecuritySummary = async (startDate, endDate) => {
  const query = {
    action: { $regex: /^security\./ },
    createdAt: {
      $gte: new Date(startDate || Date.now() - 24 * 60 * 60 * 1000),
      $lte: new Date(endDate || Date.now())
    }
  };
  
  const events = await AuditLog.aggregate([
    { $match: query },
    {
      $group: {
        _id: '$action',
        count: { $sum: 1 },
        failed: { $sum: { $cond: [{ $eq: ['$success', false] }, 1, 0] } }
      }
    },
    { $sort: { count: -1 } }
  ]);
  
  const ipCounts = await AuditLog.aggregate([
    { $match: query },
    { $group: { _id: '$ip', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 10 }
  ]);
  
  return {
    eventsByType: events,
    topOffendingIPs: ipCounts,
    totalEvents: events.reduce((sum, e) => sum + e.count, 0)
  };
};

/**
 * Export audit logs
 */
const exportAuditLogs = async (filters = {}, format = 'json') => {
  const { logs } = await getAuditLogs({ ...filters, limit: 10000 });
  
  if (format === 'json') {
    return JSON.stringify(logs, null, 2);
  }
  
  if (format === 'csv') {
    const headers = ['timestamp', 'action', 'actor', 'target', 'ip', 'success', 'severity'];
    const rows = logs.map(log => [
      log.createdAt,
      log.action,
      log.actor_id?.username || 'system',
      log.target_user_id?.username || 'N/A',
      log.ip,
      log.success,
      log.severity
    ]);
    
    return [headers, ...rows].map(row => row.join(',')).join('\n');
  }
  
  return logs;
};

/**
 * Clean up old audit logs
 */
const cleanupOldLogs = async (daysToKeep = 90) => {
  const cutoffDate = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000);
  
  const result = await AuditLog.deleteMany({
    createdAt: { $lt: cutoffDate },
    severity: { $ne: 'emergency' } // Keep emergency logs longer
  });
  
  logger.info(`Cleaned up ${result.deletedCount} old audit logs`);
  
  return result.deletedCount;
};

module.exports = {
  AuditActions,
  SeverityLevels,
  createAuditLog,
  auditMiddleware,
  logAuthEvent,
  logAdminAction,
  logSecurityEvent,
  getAuditLogs,
  getSecuritySummary,
  exportAuditLogs,
  cleanupOldLogs,
  getClientIP,
  getSeverityForAction
};
