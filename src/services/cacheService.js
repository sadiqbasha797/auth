/**
 * Redis Cache Service for scalable caching layer
 * Handles caching of frequently accessed data like user permissions and sessions
 */

const Redis = require('ioredis');

// Redis client singleton
let redisClient = null;

/**
 * Initialize Redis connection
 * @returns {Redis} Redis client instance
 */
const initRedis = () => {
  if (redisClient && redisClient.status === 'ready') {
    return redisClient;
  }

  // Build Redis connection options
  const redisHost = process.env.REDIS_HOST || 'localhost';
  const redisPort = parseInt(process.env.REDIS_PORT) || 6379;
  const redisUsername = process.env.REDIS_USERNAME || 'default';
  const redisPassword = process.env.REDIS_PASSWORD || '';
  const redisDb = parseInt(process.env.REDIS_DB) || 0;
  const useTLS = process.env.REDIS_TLS === 'true';
  
  // Build connection string for cloud Redis
  let redisUrl;
  if (redisPassword) {
    redisUrl = `redis://${redisUsername}:${redisPassword}@${redisHost}:${redisPort}/${redisDb}`;
  } else {
    redisUrl = `redis://${redisHost}:${redisPort}/${redisDb}`;
  }
  
  redisClient = new Redis(redisUrl, {
    retryDelayOnFailover: 100,
    maxRetriesPerRequest: 3,
    lazyConnect: true,
    enableReadyCheck: true,
    retryStrategy: (times) => {
      const delay = Math.min(times * 50, 2000);
      return delay;
    },
    // TLS configuration for cloud Redis
    tls: useTLS ? {
      rejectUnauthorized: false,
      checkServerIdentity: false,
      // Use TLSv1.2 for compatibility
      minVersion: 'TLSv1.2'
    } : undefined,
    // Connection timeout
    connectTimeout: 15000,
    // Enable offline queue for resilience
    enableOfflineQueue: true,
    // Offline queue timeout
    offlineQueueTimeout: 5000,
    // Enable ready check with longer interval for cloud Redis
    readyCheckInterval: 1000,
    readyCheckMaxAttempts: 10,
    // Enable command logging for debugging
    showFriendlyErrorStack: true
  });

  redisClient.on('error', (err) => {
    console.error('Redis connection error:', err.message);
  });

  redisClient.on('connect', () => {
    console.log('Redis connected successfully');
  });

  return redisClient;
};

/**
 * Get Redis client, initializing if necessary
 * @returns {Redis} Redis client instance
 */
const getRedisClient = () => {
  if (!redisClient) {
    return initRedis();
  }
  return redisClient;
};

/**
 * Cache key prefixes for different data types
 */
const CACHE_KEYS = {
  USER_PERMISSIONS: 'user:permissions:',
  USER_SESSION: 'user:session:',
  SESSION_VALIDATION: 'session:valid:',
  ROLE_PERMISSIONS: 'role:permissions:',
  ACTIVE_SESSION_COUNT: 'session:count:'
};

/**
 * Default TTL values in seconds
 */
const CACHE_TTL = {
  USER_PERMISSIONS: 300, // 5 minutes
  SESSION_VALIDATION: 60, // 1 minute
  ROLE_PERMISSIONS: 600, // 10 minutes
  ACTIVE_SESSION_COUNT: 30 // 30 seconds
};

/**
 * Get value from cache
 * @param {string} key - Cache key
 * @returns {Promise<any>} Cached value or null
 */
const get = async (key) => {
  try {
    const client = getRedisClient();
    const value = await client.get(key);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    console.error(`Cache get error for key ${key}:`, error.message);
    return null;
  }
};

/**
 * Set value in cache with TTL
 * @param {string} key - Cache key
 * @param {any} value - Value to cache
 * @param {number} ttl - Time to live in seconds
 * @returns {Promise<boolean>} Success status
 */
const set = async (key, value, ttl = CACHE_TTL.USER_PERMISSIONS) => {
  try {
    const client = getRedisClient();
    await client.setex(key, ttl, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Cache set error for key ${key}:`, error.message);
    return false;
  }
};

/**
 * Delete value from cache
 * @param {string} key - Cache key
 * @returns {Promise<boolean>} Success status
 */
const del = async (key) => {
  try {
    const client = getRedisClient();
    await client.del(key);
    return true;
  } catch (error) {
    console.error(`Cache delete error for key ${key}:`, error.message);
    return false;
  }
};

/**
 * Delete multiple keys matching a pattern
 * @param {string} pattern - Key pattern to match
 * @returns {Promise<number>} Number of keys deleted
 */
const delPattern = async (pattern) => {
  try {
    const client = getRedisClient();
    const keys = await client.keys(pattern);
    if (keys.length > 0) {
      await client.del(...keys);
    }
    return keys.length;
  } catch (error) {
    console.error(`Cache pattern delete error for pattern ${pattern}:`, error.message);
    return 0;
  }
};

/**
 * Check if key exists in cache
 * @param {string} key - Cache key
 * @returns {Promise<boolean>} True if key exists
 */
const exists = async (key) => {
  try {
    const client = getRedisClient();
    const result = await client.exists(key);
    return result === 1;
  } catch (error) {
    console.error(`Cache exists check error for key ${key}:`, error.message);
    return false;
  }
};

/**
 * Increment a counter in cache
 * @param {string} key - Cache key
 * @returns {Promise<number>} New value
 */
const incr = async (key) => {
  try {
    const client = getRedisClient();
    return await client.incr(key);
  } catch (error) {
    console.error(`Cache increment error for key ${key}:`, error.message);
    return 0;
  }
};

/**
 * Set TTL on existing key
 * @param {string} key - Cache key
 * @param {number} ttl - Time to live in seconds
 * @returns {Promise<boolean>} Success status
 */
const expire = async (key, ttl) => {
  try {
    const client = getRedisClient();
    await client.expire(key, ttl);
    return true;
  } catch (error) {
    console.error(`Cache expire error for key ${key}:`, error.message);
    return false;
  }
};

/**
 * Get remaining TTL for a key
 * @param {string} key - Cache key
 * @returns {Promise<number>} TTL in seconds, -1 if no TTL, -2 if key doesn't exist
 */
const ttl = async (key) => {
  try {
    const client = getRedisClient();
    return await client.ttl(key);
  } catch (error) {
    console.error(`Cache TTL check error for key ${key}:`, error.message);
    return -2;
  }
};

/**
 * Cache user permissions
 * @param {string} userId - User ID
 * @param {Object} permissions - User permissions object
 * @returns {Promise<boolean>} Success status
 */
const cacheUserPermissions = async (userId, permissions) => {
  const key = `${CACHE_KEYS.USER_PERMISSIONS}${userId}`;
  return await set(key, permissions, CACHE_TTL.USER_PERMISSIONS);
};

/**
 * Get cached user permissions
 * @param {string} userId - User ID
 * @returns {Promise<Object|null>} Cached permissions or null
 */
const getCachedUserPermissions = async (userId) => {
  const key = `${CACHE_KEYS.USER_PERMISSIONS}${userId}`;
  return await get(key);
};

/**
 * Invalidate user permissions cache
 * @param {string} userId - User ID
 * @returns {Promise<boolean>} Success status
 */
const invalidateUserPermissions = async (userId) => {
  const key = `${CACHE_KEYS.USER_PERMISSIONS}${userId}`;
  return await del(key);
};

/**
 * Cache session validation result
 * @param {string} sessionId - Session ID
 * @param {boolean} isValid - Whether session is valid
 * @returns {Promise<boolean>} Success status
 */
const cacheSessionValidation = async (sessionId, isValid) => {
  const key = `${CACHE_KEYS.SESSION_VALIDATION}${sessionId}`;
  return await set(key, { valid: isValid, timestamp: Date.now() }, CACHE_TTL.SESSION_VALIDATION);
};

/**
 * Get cached session validation
 * @param {string} sessionId - Session ID
 * @returns {Promise<Object|null>} Cached validation result or null
 */
const getCachedSessionValidation = async (sessionId) => {
  const key = `${CACHE_KEYS.SESSION_VALIDATION}${sessionId}`;
  return await get(key);
};

/**
 * Invalidate session validation cache
 * @param {string} sessionId - Session ID
 * @returns {Promise<boolean>} Success status
 */
const invalidateSessionValidation = async (sessionId) => {
  const key = `${CACHE_KEYS.SESSION_VALIDATION}${sessionId}`;
  return await del(key);
};

/**
 * Cache role permissions
 * @param {string} roleId - Role ID
 * @param {Object} permissions - Role permissions
 * @returns {Promise<boolean>} Success status
 */
const cacheRolePermissions = async (roleId, permissions) => {
  const key = `${CACHE_KEYS.ROLE_PERMISSIONS}${roleId}`;
  return await set(key, permissions, CACHE_TTL.ROLE_PERMISSIONS);
};

/**
 * Get cached role permissions
 * @param {string} roleId - Role ID
 * @returns {Promise<Object|null>} Cached permissions or null
 */
const getCachedRolePermissions = async (roleId) => {
  const key = `${CACHE_KEYS.ROLE_PERMISSIONS}${roleId}`;
  return await get(key);
};

/**
 * Invalidate role permissions cache
 * @param {string} roleId - Role ID
 * @returns {Promise<boolean>} Success status
 */
const invalidateRolePermissions = async (roleId) => {
  const key = `${CACHE_KEYS.ROLE_PERMISSIONS}${roleId}`;
  return await del(key);
};

/**
 * Cache active session count
 * @param {string} userId - User ID
 * @param {number} count - Active session count
 * @returns {Promise<boolean>} Success status
 */
const cacheActiveSessionCount = async (userId, count) => {
  const key = `${CACHE_KEYS.ACTIVE_SESSION_COUNT}${userId}`;
  return await set(key, { count }, CACHE_TTL.ACTIVE_SESSION_COUNT);
};

/**
 * Get cached active session count
 * @param {string} userId - User ID
 * @returns {Promise<number|null>} Cached count or null
 */
const getCachedActiveSessionCount = async (userId) => {
  const key = `${CACHE_KEYS.ACTIVE_SESSION_COUNT}${userId}`;
  const result = await get(key);
  return result ? result.count : null;
};

/**
 * Close Redis connection
 */
const closeRedis = async () => {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
};

/**
 * Check if Redis is connected and available
 * @returns {Promise<boolean>} True if Redis is available
 */
const isRedisAvailable = async () => {
  try {
    const client = getRedisClient();
    const result = await client.ping();
    return result === 'PONG';
  } catch (error) {
    return false;
  }
};

module.exports = {
  initRedis,
  getRedisClient,
  get,
  set,
  del,
  delPattern,
  exists,
  incr,
  expire,
  ttl,
  cacheUserPermissions,
  getCachedUserPermissions,
  invalidateUserPermissions,
  cacheSessionValidation,
  getCachedSessionValidation,
  invalidateSessionValidation,
  cacheRolePermissions,
  getCachedRolePermissions,
  invalidateRolePermissions,
  cacheActiveSessionCount,
  getCachedActiveSessionCount,
  closeRedis,
  isRedisAvailable,
  CACHE_KEYS,
  CACHE_TTL
};
