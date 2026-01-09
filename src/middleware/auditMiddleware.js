const AuditLog = require('../models/AuditLog');

/**
 * Get client IP address for audit logging
 * @param {Object} req - Express request object
 * @returns {string} - Client IP address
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
 * Middleware to automatically log important actions
 * @param {string} action - The action being performed
 * @param {Object} options - Additional options
 * @returns {Function} - Express middleware function
 */
const auditLog = (action, options = {}) => {
  const { 
    includeRequestBody = false,
    sensitiveFields = ['password', 'token', 'refresh_token', 'secret', 'api_key'] 
  } = options;

  return async (req, res, next) => {
    // Capture the original response methods to intercept the response
    const originalSend = res.send;
    const startTime = Date.now();

    res.send = function (body) {
      // Call the original send method
      originalSend.call(this, body);
      
      // Log the action after the response is sent
      setImmediate(async () => {
        try {
          const duration = Date.now() - startTime;
          
          // Determine if operation was successful
          const success = res.statusCode >= 200 && res.statusCode < 400;
          
          // Prepare sanitized request data if needed
          let requestData = null;
          if (includeRequestBody && req.body) {
            requestData = { ...req.body };
            // Remove sensitive fields
            sensitiveFields.forEach(field => {
              if (requestData[field]) {
                requestData[field] = '[REDACTED]';
              }
            });
          }

          // Create audit log entry
          await AuditLog.create({
            actor_id: req.user?.id || req.tokenData?.sub || null,
            action,
            target_user_id: req.body?.user_id || req.params?.userId || req.params?.id || null,
            page_id: req.body?.page_id || req.params?.pageId || null,
            element_id: req.body?.element_id || req.params?.elementId || null,
            ip: getClientIP(req),
            user_agent: req.get('User-Agent'),
            success,
            status_code: res.statusCode,
            request_method: req.method,
            request_path: req.path,
            duration_ms: duration,
            request_data: requestData
          });
        } catch (error) {
          // Log error but don't affect the main request
          console.error('Audit logging error:', error.message);
        }
      });
    };
    
    next();
  };
};

/**
 * Manual audit log function for logging specific events
 * @param {Object} logData - Data for the audit log
 */
const createAuditLog = async (logData) => {
  try {
    const auditLogEntry = new AuditLog({
      actor_id: logData.actor_id,
      action: logData.action,
      target_user_id: logData.target_user_id,
      page_id: logData.page_id,
      element_id: logData.element_id,
      ip: logData.ip || 'unknown',
      user_agent: logData.user_agent || 'unknown',
      success: logData.success !== false,
      status_code: logData.status_code || 200,
      request_method: logData.method || 'UNKNOWN',
      request_path: logData.path || 'unknown',
      metadata: logData.metadata || {}
    });
    
    await auditLogEntry.save();
    return auditLogEntry;
  } catch (error) {
    console.error('Error creating audit log:', error.message);
    throw error;
  }
};

/**
 * Log authentication events
 * @param {Object} req - Express request object
 * @param {string} action - Action type (login, logout, register, etc.)
 * @param {boolean} success - Whether the action was successful
 * @param {string} message - Additional message
 */
const logAuthEvent = async (req, action, success, message = '') => {
  try {
    await createAuditLog({
      actor_id: req.user?.id || req.body?.email,
      action: `auth.${action}`,
      ip: getClientIP(req),
      user_agent: req.get('User-Agent'),
      success,
      metadata: {
        email: req.body?.email ? '[MASKED]' : undefined,
        device: req.body?.device,
        message
      }
    });
  } catch (error) {
    console.error('Error logging auth event:', error.message);
  }
};

/**
 * Log security events
 * @param {Object} req - Express request object
 * @param {string} event - Security event type
 * @param {boolean} success - Whether the event was successful
 * @param {Object} details - Additional details
 */
const logSecurityEvent = async (req, event, success, details = {}) => {
  try {
    await createAuditLog({
      actor_id: req.user?.id || null,
      action: `security.${event}`,
      ip: getClientIP(req),
      user_agent: req.get('User-Agent'),
      success,
      metadata: {
        ...details,
        user_agent: req.get('User-Agent'),
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Error logging security event:', error.message);
  }
};

/**
 * Get audit logs for a specific user
 * @param {string} userId - User ID to get audit logs for
 * @param {number} limit - Number of logs to return (default: 50)
 * @param {number} skip - Number of logs to skip (for pagination)
 * @returns {Array} - Array of audit logs
 */
const getUserAuditLogs = async (userId, limit = 50, skip = 0) => {
  try {
    const logs = await AuditLog.find({
      $or: [
        { actor_id: userId },
        { target_user_id: userId }
      ]
    })
    .sort({ createdAt: -1 })
    .limit(limit)
    .skip(skip)
    .populate('actor_id', 'username email')
    .populate('target_user_id', 'username email');
    
    return logs;
  } catch (error) {
    console.error('Error getting user audit logs:', error.message);
    throw error;
  }
};

/**
 * Get audit logs for admin review
 * @param {number} limit - Number of logs to return (default: 50)
 * @param {number} skip - Number of logs to skip (for pagination)
 * @param {string} actionFilter - Filter by specific action type (optional)
 * @returns {Array} - Array of audit logs
 */
const getAdminAuditLogs = async (limit = 50, skip = 0, actionFilter = null) => {
  try {
    const query = actionFilter ? { action: { $regex: actionFilter, $options: 'i' } } : {};
    
    const logs = await AuditLog.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip)
      .populate('actor_id', 'username email')
      .populate('target_user_id', 'username email');
    
    return logs;
  } catch (error) {
    console.error('Error getting admin audit logs:', error.message);
    throw error;
  }
};

/**
 * Get failed auth attempts for security monitoring
 * @param {number} limit - Number of logs to return
 * @returns {Array} - Array of failed auth attempts
 */
const getFailedAuthAttempts = async (limit = 100) => {
  try {
    const logs = await AuditLog.find({
      action: { $regex: /^auth\./ },
      success: false
    })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('action actor_id ip user_agent createdAt');
    
    return logs;
  } catch (error) {
    console.error('Error getting failed auth attempts:', error.message);
    throw error;
  }
};

module.exports = {
  auditLog,
  createAuditLog,
  logAuthEvent,
  logSecurityEvent,
  getUserAuditLogs,
  getAdminAuditLogs,
  getFailedAuthAttempts,
  getClientIP
};
