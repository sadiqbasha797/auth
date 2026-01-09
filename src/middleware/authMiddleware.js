const { verifyAccessToken } = require('../utils/jwtUtils');
const authService = require('../services/authService');
const { getActiveSessionCount, isSessionValid } = require('../utils/securityUtils');
const { getJwtSecret, getAdminRoleIds, getSuperAdminRoleId } = require('../utils/configUtils');
const { sanitizeString } = require('../utils/sanitizationUtils');
const crypto = require('crypto');

/**
 * Timing-safe string comparison to prevent timing attacks
 * @param {string} a - First string
 * @param {string} b - Second string
 * @returns {boolean} - True if strings are equal
 */
const safeStringCompare = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch (error) {
    return false;
  }
};

/**
 * Middleware to authenticate and authorize requests with access token
 */
const authenticateToken = async (req, res, next) => {
  try {
    // Get JWT secret from config utility
    const jwtSecret = getJwtSecret();
    
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Access token required'
      });
    }
    
    const token = authHeader.substring(7); // Remove 'Bearer ' prefix
    
    // Verify the token
    const tokenData = verifyAccessToken(token, jwtSecret);
    
    // Validate session
    const sessionData = await authService.validateSession(tokenData);
    
    // Additional security checks
    const isValid = await isSessionValid(tokenData.session_id);
    if (!isValid) {
      return res.status(401).json({
        success: false,
        message: 'Session is invalid or has been revoked'
      });
    }
    
    // Check for excessive sessions (potential security issue)
    const activeSessionCount = await getActiveSessionCount(tokenData.sub);
    if (activeSessionCount > 10) { // Configurable limit
      console.warn(`User ${tokenData.sub} has ${activeSessionCount} active sessions`);
      // In a real application, you might want to take additional actions here
    }
    
    // Attach user data to request object
    req.user = sessionData.user;
    req.tokenData = tokenData;
    
    next();
  } catch (error) {
    res.status(401).json({
      success: false,
      message: error.message
    });
  }
};

/**
 * Middleware to check if user has admin privileges
 */
const requireAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required'
    });
  }
  
  try {
    const adminRoleIds = getAdminRoleIds();
    const userRoleIdStr = req.user.role_id?.toString();
    
    if (!userRoleIdStr) {
      return res.status(403).json({
        success: false,
        message: 'Admin privileges required'
      });
    }
    
    // Use timing-safe comparison for each role
    const hasAdminRole = adminRoleIds.some(roleId => 
      safeStringCompare(userRoleIdStr, roleId)
    );
    
    if (!hasAdminRole) {
      return res.status(403).json({
        success: false,
        message: 'Admin privileges required'
      });
    }
    
    next();
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Configuration error'
    });
  }
};

/**
 * Middleware to check if user has super admin privileges
 */
const requireSuperAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required'
    });
  }
  
  try {
    // Check role_id first (for role reference model)
    const superAdminRoleId = getSuperAdminRoleId();
    const userRoleIdStr = req.user.role_id?.toString();
    
    // Also check the role string field (for direct role assignment)
    const userRoleStr = req.user.role;
    
    // Allow access if role_id matches OR role string is 'super-admin' or 'admin'
    // This matches the frontend's role check in users.js
    const hasSuperAdminRole = (userRoleIdStr && safeStringCompare(userRoleIdStr, superAdminRoleId)) || 
                              (userRoleStr === 'super-admin') ||
                              (userRoleStr === 'admin');
    
    if (!hasSuperAdminRole) {
      return res.status(403).json({
        success: false,
        message: 'Super admin privileges required'
      });
    }
    
    next();
  } catch (error) {
    // If SUPER_ADMIN_ROLE_ID is not configured, fall back to role string check
    if (req.user.role === 'super-admin' || req.user.role === 'admin') {
      return next();
    }
    res.status(500).json({
      success: false,
      message: 'Configuration error'
    });
  }
};

/**
 * Middleware to check if user has specific role
 * @param {string|Array} roles - Role ID or array of role IDs
 */
const requireRole = (roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }
    
    const userRoleId = req.user.role_id?.toString();
    const requiredRoles = Array.isArray(roles) ? roles : [roles];
    
    if (!userRoleId) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }
    
    // Use timing-safe comparison
    const hasRequiredRole = requiredRoles.some(roleId => 
      safeStringCompare(userRoleId, roleId)
    );
    
    if (!hasRequiredRole) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }
    
    next();
  };
};

/**
 * Middleware to rate limit auth endpoints
 * Uses the proper rate limiter from rateLimit middleware
 */
const { rateLimitAuth: authRateLimiter } = require('../middleware/rateLimit');

// Re-export for backwards compatibility
const rateLimitAuth = authRateLimiter;

module.exports = {
  authenticateToken,
  requireRole,
  requireAdmin,
  requireSuperAdmin,
  rateLimitAuth
};