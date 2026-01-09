/**
 * Configuration utilities to centralize environment variable access
 * All sensitive configuration should be managed through environment variables
 */

// Cache for configuration values to avoid repeated env lookups
const configCache = new Map();

/**
 * Get cached configuration value
 * @param {string} key - Configuration key
 * @param {Function} loader - Function to load the value if not cached
 * @returns {*} - Configuration value
 */
const getConfig = (key, loader) => {
  if (!configCache.has(key)) {
    configCache.set(key, loader());
  }
  return configCache.get(key);
};

/**
 * Clear configuration cache (useful for testing)
 */
const clearConfigCache = () => {
  configCache.clear();
};

/**
 * Get JWT secret from environment
 * @returns {string} - JWT secret
 */
const getJwtSecret = () => {
  return getConfig('JWT_SECRET', () => {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET environment variable is not configured');
    }
    // Validate minimum length for security
    if (jwtSecret.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters long');
    }
    return jwtSecret;
  });
};

/**
 * Get admin role IDs from environment
 * @returns {Array<string>} - Array of admin role IDs
 */
const getAdminRoleIds = () => {
  return getConfig('ADMIN_ROLE_IDS', () => {
    const adminRoleIds = process.env.ADMIN_ROLE_IDS;
    if (!adminRoleIds) {
      throw new Error('ADMIN_ROLE_IDS environment variable is not configured');
    }
    // Validate that it's a comma-separated list
    const roleIds = adminRoleIds.split(',').map(id => id.trim());
    if (roleIds.length === 0 || roleIds.some(id => !id)) {
      throw new Error('ADMIN_ROLE_IDS must contain valid role IDs');
    }
    return roleIds;
  });
};

/**
 * Get super admin role ID from environment
 * @returns {string} - Super admin role ID
 */
const getSuperAdminRoleId = () => {
  return getConfig('SUPER_ADMIN_ROLE_ID', () => {
    const superAdminRoleId = process.env.SUPER_ADMIN_ROLE_ID;
    if (!superAdminRoleId) {
      throw new Error('SUPER_ADMIN_ROLE_ID environment variable is not configured');
    }
    return superAdminRoleId;
  });
};

/**
 * Get maximum active sessions per user
 * @returns {number} - Maximum number of active sessions
 */
const getMaxActiveSessions = () => {
  return getConfig('MAX_ACTIVE_SESSIONS', () => {
    const maxSessions = parseInt(process.env.MAX_ACTIVE_SESSIONS, 10);
    if (isNaN(maxSessions) || maxSessions < 1) {
      return 10; // Default value
    }
    return maxSessions;
  });
};

/**
 * Get session expiration time in seconds
 * @returns {number} - Session expiration time
 */
const getSessionExpiration = () => {
  return getConfig('SESSION_EXPIRATION', () => {
    const expiration = parseInt(process.env.SESSION_EXPIRATION, 10);
    if (isNaN(expiration) || expiration < 60) {
      return 86400; // Default 24 hours
    }
    return expiration;
  });
};

/**
 * Get access token expiration time in seconds
 * @returns {number} - Access token expiration time
 */
const getAccessTokenExpiration = () => {
  return getConfig('ACCESS_TOKEN_EXPIRATION', () => {
    const expiration = parseInt(process.env.ACCESS_TOKEN_EXPIRATION, 10);
    if (isNaN(expiration) || expiration < 60) {
      return 900; // Default 15 minutes
    }
    return expiration;
  });
};

/**
 * Get refresh token expiration time in seconds
 * @returns {number} - Refresh token expiration time
 */
const getRefreshTokenExpiration = () => {
  return getConfig('REFRESH_TOKEN_EXPIRATION', () => {
    const expiration = parseInt(process.env.REFRESH_TOKEN_EXPIRATION, 10);
    if (isNaN(expiration) || expiration < 60) {
      return 604800; // Default 7 days
    }
    return expiration;
  });
};

/**
 * Check if the application is running in production mode
 * @returns {boolean} - True if production mode
 */
const isProduction = () => {
  return getConfig('NODE_ENV', () => {
    return process.env.NODE_ENV === 'production';
  });
};

/**
 * Get allowed CORS origins
 * @returns {Array<string>} - Array of allowed origins
 */
const getAllowedOrigins = () => {
  return getConfig('ALLOWED_ORIGINS', () => {
    const origins = process.env.ALLOWED_ORIGINS;
    if (!origins) {
      return ['*'];
    }
    return origins.split(',').map(origin => origin.trim());
  });
};

module.exports = {
  getJwtSecret,
  getAdminRoleIds,
  getSuperAdminRoleId,
  getMaxActiveSessions,
  getSessionExpiration,
  getAccessTokenExpiration,
  getRefreshTokenExpiration,
  isProduction,
  getAllowedOrigins,
  clearConfigCache
};
