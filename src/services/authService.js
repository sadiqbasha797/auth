const User = require('../models/User');
const Role = require('../models/Role');
const Session = require('../models/Session');
const sessionService = require('../services/sessionService');
const { hashPassword, comparePassword, validatePasswordStrength } = require('../utils/passwordUtils');
const { generateAccessToken } = require('../utils/jwtUtils');
const { generateTokenAndHash, hashRefreshToken, isTokenExpired } = require('../utils/tokenUtils');
const { detectTokenReuse, blacklistRefreshToken, unblacklistRefreshToken } = require('../utils/securityUtils');
const crypto = require('crypto');

// Configuration
const MAX_SESSIONS_PER_USER = parseInt(process.env.MAX_SESSIONS_PER_USER) || 10;

/**
 * Generate device fingerprint for session uniqueness
 * Creates a stable identifier based on device characteristics
 */
const generateDeviceId = (device, userAgent, ip) => {
  const components = [
    device || 'unknown',
    userAgent || '',
    ip || '',
    'session-fingerprint-v1'
  ];
  return crypto.createHash('sha256').update(components.join('|')).digest('hex');
};

/**
 * Register a new user
 * @param {Object} userData - User registration data
 * @param {string} jwtSecret - JWT secret for access token generation
 * @returns {Object} - User data and tokens
 */
const registerUser = async (userData, jwtSecret) => {
  const { username, email, password, device, ip, userAgent } = userData;
  
  // Validate password strength
  const passwordValidation = validatePasswordStrength(password);
  if (!passwordValidation.isValid) {
    throw new Error(`Password validation failed: ${passwordValidation.errors.join(', ')}`);
  }
  
  // Hash the password
  const password_hash = await hashPassword(password);
  
  // Create user
  const user = new User({
    username,
    email,
    password_hash
  });
  
  await user.save();
  
  // Generate device fingerprint
  const deviceId = generateDeviceId(device, userAgent, ip);
  
  // Create session
  const { token: refreshToken, hash: refreshTokenHash } = generateTokenAndHash();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  
  const session = new Session({
    user_id: user._id,
    refresh_token_hash: refreshTokenHash,
    device,
    device_id: deviceId,
    ip,
    perm_version_at_creation: user.perm_version,
    expires_at: expiresAt,
    metadata: {
      userAgent: userAgent || ''
    }
  });
  
  await session.save();
  
  // Generate access token
  const accessToken = generateAccessToken(
    { 
      sub: user._id.toString(), 
      session_id: session._id.toString(),
      perm_version: user.perm_version
    },
    jwtSecret,
    '1h' // 1 hour expiry (extended from 15m)
  );
  
  return {
    user: {
      id: user._id,
      username: user.username,
      email: user.email
    },
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken
    }
  };
};

/**
 * Authenticate user and create session
 * @param {Object} credentials - Login credentials
 * @param {string} jwtSecret - JWT secret for access token generation
 * @returns {Object} - User data and tokens
 */
const loginUser = async (credentials, jwtSecret) => {
  const { email, password, device, ip, userAgent } = credentials;
  
  // Find user by email
  const user = await User.findOne({ email }).select('+password_hash');
  if (!user) {
    throw new Error('Invalid credentials');
  }
  
  // Check if user is active
  if (user.status !== 'active') {
    throw new Error('Account is disabled');
  }
  
  // Compare password
  const isPasswordValid = await comparePassword(password, user.password_hash);
  if (!isPasswordValid) {
    throw new Error('Invalid credentials');
  }
  
  // Generate device fingerprint for session uniqueness
  const deviceId = generateDeviceId(device, userAgent, ip);
  
  // Revoke all existing sessions for this user on the same device
  // This ensures one active session per device
  await sessionService.revokeDeviceSessions(user._id, device, 'new_login');
  
  // Enforce session cap per user - revoke oldest sessions if limit exceeded
  const currentSessionCount = await sessionService.getUserSessionCount(user._id);
  if (currentSessionCount >= MAX_SESSIONS_PER_USER) {
    // Get oldest sessions and revoke them
    const oldestSessions = await Session.find({
      user_id: user._id,
      status: 'active'
    }).sort({ createdAt: 1 }).limit(currentSessionCount - MAX_SESSIONS_PER_USER + 1);
    
    for (const session of oldestSessions) {
      await sessionService.revokeSession(session._id, 'session_limit_exceeded');
    }
  }
  
  // Create new session
  const { token: refreshToken, hash: refreshTokenHash } = generateTokenAndHash();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  
  const session = new Session({
    user_id: user._id,
    refresh_token_hash: refreshTokenHash,
    device,
    device_id: deviceId,
    ip,
    perm_version_at_creation: user.perm_version,
    expires_at: expiresAt,
    metadata: {
      userAgent: userAgent || ''
    }
  });
  
  await session.save();
  
  // Generate access token
  const accessToken = generateAccessToken(
    { 
      sub: user._id.toString(), 
      session_id: session._id.toString(),
      perm_version: user.perm_version
    },
    jwtSecret,
    '1h' // 1 hour expiry (extended from 15m)
  );
  
  // Don't return password hash
  const userObj = user.toObject();
  delete userObj.password_hash;
  
  // Get role name from role_id
  let role = 'user'; // Default role
  if (user.role_id) {
    try {
      const roleDoc = await Role.findById(user.role_id);
      if (roleDoc) {
        role = roleDoc.name;
      }
    } catch (err) {
      // Role lookup failed, use default
    }
  }
  
  // Also check if user has a direct role field (for admin-created users)
  if (user.role) {
    role = user.role;
  }
  
  // Add role to user object
  userObj.role = role;
  
  return {
    user: userObj,
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken
    }
  };
};

/**
 * Refresh access token using refresh token
 * @param {string} refreshToken - Refresh token provided by client
 * @param {string} jwtSecret - JWT secret for access token generation
 * @returns {Object} - New access token
 */
const refreshAccessToken = async (refreshToken, jwtSecret) => {
  if (!refreshToken) {
    throw new Error('Refresh token is required');
  }
  
  // Hash the provided refresh token
  const refreshTokenHash = hashRefreshToken(refreshToken);
  
  // Check for token reuse
  const isReused = await detectTokenReuse(refreshTokenHash);
  if (isReused) {
    // Find and revoke all sessions with this token hash
    await Session.updateMany(
      { refresh_token_hash: refreshTokenHash },
      { status: 'revoked' }
    );
    throw new Error('Token reuse detected - all associated sessions have been revoked');
  }
  
  // Find session by hash
  const session = await Session.findOne({
    refresh_token_hash: refreshTokenHash
  }).populate('user_id');
  
  if (!session) {
    throw new Error('Invalid refresh token');
  }
  
  // Check if session is active
  if (session.status !== 'active') {
    throw new Error('Session is not active');
  }
  
  // Check if token is expired
  if (isTokenExpired(session.expires_at)) {
    // Mark session as revoked
    session.status = 'revoked';
    await session.save();
    throw new Error('Refresh token has expired');
  }
  
  const user = session.user_id;
  
  // Check if user still exists and is active
  if (!user || user.status !== 'active') {
    throw new Error('User account is disabled or does not exist');
  }
  
  // Check permission version to enforce forced logout
  if (user.perm_version !== session.perm_version_at_creation) {
    throw new Error('Permission version mismatch - forced logout required');
  }
  
  // Generate new refresh token and update session
  const { token: newRefreshToken, hash: newRefreshTokenHash } = generateTokenAndHash();
  const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  
  // Blacklist the old refresh token before updating session
  await blacklistRefreshToken(refreshTokenHash);
  
  session.refresh_token_hash = newRefreshTokenHash;
  session.expires_at = newExpiresAt;
  session.last_used_at = new Date();
  await session.save();
  
  // Generate new access token
  const newAccessToken = generateAccessToken(
    { 
      sub: user._id.toString(), 
      session_id: session._id.toString(),
      perm_version: user.perm_version
    },
    jwtSecret,
    '1h' // 1 hour expiry (extended from 15m)
  );
  
  return {
    access_token: newAccessToken,
    refresh_token: newRefreshToken
  };
};

/**
 * Logout user from current session
 * @param {string} sessionId - Session ID to revoke
 * @returns {boolean} - Success status
 */
const logoutUser = async (sessionId) => {
  if (!sessionId) {
    throw new Error('Session ID is required');
  }
  
  const session = await Session.findById(sessionId);
  if (!session) {
    throw new Error('Session not found');
  }
  
  // Remove refresh token from blacklist if present
  if (session.refresh_token_hash) {
    await unblacklistRefreshToken(session.refresh_token_hash);
  }
  
  session.status = 'revoked';
  await session.save();
  
  return true;
};

/**
 * Logout user from all sessions
 * @param {string} userId - User ID
 * @returns {boolean} - Success status
 */
const logoutUserAll = async (userId) => {
  if (!userId) {
    throw new Error('User ID is required');
  }
  
  // Get all active sessions for the user
  const sessions = await Session.find({ user_id: userId, status: 'active' });
  
  // Unblacklist all refresh tokens
  for (const session of sessions) {
    if (session.refresh_token_hash) {
      await unblacklistRefreshToken(session.refresh_token_hash);
    }
  }
  
  // Revoke all active sessions for the user
  await Session.updateMany(
    { user_id: userId, status: 'active' },
    { 
      status: 'revoked',
      $set: {
        'metadata.revokedAt': new Date(),
        'metadata.revokedReason': 'logout_all'
      }
    }
  );
  
  // Increment permission version to force logout of any remaining sessions
  await User.findByIdAndUpdate(
    userId,
    { $inc: { perm_version: 1 } }
  );
  
  return true;
};

/**
 * Validate access token and check session
 * @param {string} tokenData - Token data with user ID and session ID
 * @returns {Object} - Validated user data
 */
const validateSession = async (tokenData) => {
  const { sub: userId, session_id: sessionId, perm_version: tokenPermVersion } = tokenData;
  
  // Find user and session
  const [user, session] = await Promise.all([
    User.findById(userId),
    Session.findById(sessionId)
  ]);
  
  if (!user || !session) {
    throw new Error('Invalid session');
  }
  
  // Check if user is active
  if (user.status !== 'active') {
    throw new Error('User account is disabled');
  }
  
  // Check if session is active
  if (session.status !== 'active') {
    throw new Error('Session is not active');
  }
  
  // Check permission version
  if (user.perm_version !== tokenPermVersion) {
    throw new Error('Permission version mismatch - token is stale');
  }
  
  // Update last used time for the session
  session.last_used_at = new Date();
  await session.save();
  
  return {
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
      role_id: user.role_id,
      role: user.role
    }
  };
};

module.exports = {
  registerUser,
  loginUser,
  refreshAccessToken,
  logoutUser,
  logoutUserAll,
  validateSession
};
