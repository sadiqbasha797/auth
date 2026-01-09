const express = require('express');
const User = require('../models/User');
const Role = require('../models/Role');
const authService = require('../services/authService');
const passwordService = require('../services/passwordService');
const sessionService = require('../services/sessionService');
const { verifyAccessToken } = require('../utils/jwtUtils');
const { rateLimitLogin, rateLimitAuth, rateLimitSession, rateLimitRefresh, rateLimitStrict, resetFailedLogin, trackFailedLogin } = require('../middleware/rateLimit');
const { getJwtSecret, getCookieConfig } = require('../utils/configUtils');
const { sanitizeObject } = require('../utils/sanitizationUtils');
const { Schemas, validateBody, sanitizeBody, bruteForceProtection } = require('../middleware/securityValidation');
const { logAuthEvent, logSecurityEvent } = require('../middleware/enhancedAudit');

const router = express.Router();

// Cookie configuration
const getCookieOptions = (maxAge = null) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge: maxAge || (24 * 60 * 60 * 1000) // 24 hours default
});

/**
 * @swagger
 * /auth/register:
 *   post:
 *     summary: Register a new user
 *     tags: [Authentication]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - username
 *               - email
 *               - password
 *               - confirmPassword
 *               - device
 *               - ip
 *             properties:
 *               username:
 *                 type: string
 *                 minLength: 3
 *                 maxLength: 30
 *                 pattern: '^[a-zA-Z0-9_-]+$'
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 12
 *               confirmPassword:
 *                 type: string
 *               device:
 *                 type: string
 *               ip:
 *                 type: string
 *                 format: ipv4
 *     responses:
 *       201:
 *         description: User registered successfully
 *       400:
 *         description: Validation error
 */
router.post('/register', 
  rateLimitAuth,
  sanitizeBody,
  bruteForceProtection,
  validateBody(Schemas.register),
  async (req, res) => {
    try {
      const { username, email, password, device, ip } = req.body;
      const userAgent = req.headers['user-agent'] || '';
      
      const jwtSecret = getJwtSecret();
      const result = await authService.registerUser(
        { username, email, password, device, ip, userAgent },
        jwtSecret
      );
      
      await logAuthEvent(req, 'AUTH_LOGIN', true, { action: 'registration' });
      
      res.status(201).json({
        success: true,
        message: 'User registered successfully',
        data: result
      });
    } catch (error) {
      await logAuthEvent(req, 'AUTH_LOGIN_FAILED', false, { reason: error.message });
      res.status(400).json({ 
        success: false, 
        message: error.message 
      });
    }
  }
);

/**
 * @swagger
 * /auth/login:
 *   post:
 *     summary: Authenticate user and get tokens
 *     tags: [Authentication]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *               - device
 *               - ip
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *               device:
 *                 type: string
 *               ip:
 *                 type: string
 *     responses:
 *       200:
 *         description: Login successful
 *       401:
 *         description: Invalid credentials
 */
router.post('/login', 
  rateLimitLogin,
  sanitizeBody,
  bruteForceProtection,
  validateBody(Schemas.login),
  async (req, res) => {
    try {
      const { email, password, device, ip } = req.body;
      const userAgent = req.headers['user-agent'] || '';
      
      // Use client IP from request if not provided in body
      const clientIp = ip || req.ip;
      
      const jwtSecret = getJwtSecret();
      const result = await authService.loginUser(
        { email, password, device, ip: clientIp, userAgent },
        jwtSecret
      );
      
      // Reset failed login counter on success
      resetFailedLogin(email);
      
      await logAuthEvent(req, 'AUTH_LOGIN', true, { action: 'login' });
      
      // Set HttpOnly cookies for tokens
      const cookieOptions = getCookieOptions(7 * 24 * 60 * 60 * 1000); // 7 days for refresh token
      res.cookie('admin_refresh_token', result.refresh_token, cookieOptions);
      res.cookie('admin_token', result.access_token, getCookieOptions(24 * 60 * 60 * 1000)); // 24 hours for access token
      
      res.status(200).json({
        success: true,
        message: 'Login successful',
        data: {
          access_token: result.access_token,
          refresh_token: result.refresh_token, // Also return for localStorage fallback
          user: result.user
        }
      });
    } catch (error) {
      // Track failed login attempt
      trackFailedLogin(email);
      
      await logAuthEvent(req, 'AUTH_LOGIN_FAILED', false, { reason: error.message });
      res.status(401).json({ 
        success: false, 
        message: error.message 
      });
    }
  }
);

/**
 * @swagger
 * /auth/refresh:
 *   post:
 *     summary: Refresh access token
 *     tags: [Authentication]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - refresh_token
 *             properties:
 *               refresh_token:
 *                 type: string
 *     responses:
 *       200:
 *         description: Token refreshed successfully
 *       400:
 *         description: Invalid refresh token
 */
router.post('/refresh', 
  rateLimitRefresh,
  validateBody(Schemas.refresh),
  async (req, res) => {
    try {
      // Try to get refresh token from cookie first, then from body
      let refresh_token = req.cookies.admin_refresh_token || req.body.refresh_token;
      
      if (!refresh_token) {
        return res.status(400).json({ 
          success: false, 
          message: 'Refresh token required' 
        });
      }
      
      const jwtSecret = getJwtSecret();
      const result = await authService.refreshAccessToken(refresh_token, jwtSecret);
      
      await logAuthEvent(req, 'AUTH_TOKEN_REFRESH', true);
      
      // Set new HttpOnly cookies for tokens
      const cookieOptions = getCookieOptions(7 * 24 * 60 * 60 * 1000);
      res.cookie('admin_refresh_token', result.refresh_token, cookieOptions);
      res.cookie('admin_token', result.access_token, getCookieOptions(24 * 60 * 60 * 1000));
      
      res.status(200).json({
        success: true,
        message: 'Token refreshed successfully',
        data: {
          access_token: result.access_token,
          refresh_token: result.refresh_token
        }
      });
    } catch (error) {
      // Clear cookies on error
      res.clearCookie('admin_refresh_token');
      res.clearCookie('admin_token');
      res.status(400).json({ 
        success: false, 
        message: error.message 
      });
    }
  }
);

/**
 * @swagger
 * /auth/logout:
 *   post:
 *     summary: Logout from current session
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logged out successfully
 */
router.post('/logout', 
  rateLimitSession,
  async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ 
          success: false, 
          message: 'Access token required' 
        });
      }
      
      const token = authHeader.substring(7);
      const jwtSecret = getJwtSecret();
      const tokenData = verifyAccessToken(token, jwtSecret);
      const sessionId = tokenData.session_id;
      
      await authService.logoutUser(sessionId);
      await sessionService.revokeSession(sessionId, 'logout');
      
      await logAuthEvent(req, 'AUTH_LOGOUT', true);
      
      // Clear HttpOnly cookies
      res.clearCookie('admin_refresh_token');
      res.clearCookie('admin_token');
      
      res.status(200).json({
        success: true,
        message: 'Logged out successfully'
      });
    } catch (error) {
      res.status(400).json({ 
        success: false, 
        message: error.message 
      });
    }
  }
);

/**
 * @swagger
 * /auth/logout-all:
 *   post:
 *     summary: Logout from all sessions
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logged out from all devices
 */
router.post('/logout-all', 
  rateLimitSession,
  async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ 
          success: false, 
          message: 'Access token required' 
        });
      }
      
      const token = authHeader.substring(7);
      const jwtSecret = getJwtSecret();
      const tokenData = verifyAccessToken(token, jwtSecret);
      const userId = tokenData.sub;
      
      await authService.logoutUserAll(userId);
      await sessionService.revokeAllUserSessions(userId, 'logout_all');
      
      await logAuthEvent(req, 'AUTH_LOGOUT', true, { action: 'logout_all' });
      
      // Clear HttpOnly cookies
      res.clearCookie('admin_refresh_token');
      res.clearCookie('admin_token');
      
      res.status(200).json({
        success: true,
        message: 'Logged out from all devices successfully'
      });
    } catch (error) {
      res.status(400).json({ 
        success: false, 
        message: error.message 
      });
    }
  }
);

/**
 * @swagger
 * /auth/change-password:
 *   post:
 *     summary: Change user password (invalidates all sessions)
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - currentPassword
 *               - newPassword
 *               - confirmNewPassword
 *             properties:
 *               currentPassword:
 *                 type: string
 *               newPassword:
 *                 type: string
 *                 minLength: 12
 *               confirmNewPassword:
 *                 type: string
 *     responses:
 *       200:
 *         description: Password changed successfully
 *       400:
 *         description: Validation error
 */
router.post('/change-password',
  rateLimitSession,
  validateBody(Schemas.passwordChange),
  async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          message: 'Access token required'
        });
      }
      
      const token = authHeader.substring(7);
      const jwtSecret = getJwtSecret();
      const tokenData = verifyAccessToken(token, jwtSecret);
      const userId = tokenData.sub;
      
      const { currentPassword, newPassword } = req.body;
      
      const result = await passwordService.changePassword(userId, currentPassword, newPassword);
      
      await logAuthEvent(req, 'AUTH_PASSWORD_CHANGE', true);
      
      res.status(200).json({
        success: true,
        message: result.message
      });
    } catch (error) {
      await logSecurityEvent(req, 'AUTH_PASSWORD_CHANGE', false, { reason: error.message });
      res.status(400).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /auth/verify:
 *   get:
 *     summary: Verify current access token and get user info
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Token is valid
 *       401:
 *         description: Invalid or expired token
 */
router.get('/verify',
  async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          message: 'Access token required'
        });
      }
      
      const token = authHeader.substring(7);
      const jwtSecret = getJwtSecret();
      const tokenData = verifyAccessToken(token, jwtSecret);
      
      // Fetch user from database
      const user = await User.findById(tokenData.sub);
      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'User not found'
        });
      }
      
      // Get role name
      let role = 'user';
      if (user.role) {
        role = user.role;
      } else if (user.role_id) {
        try {
          const roleDoc = await Role.findById(user.role_id);
          if (roleDoc) {
            role = roleDoc.name;
          }
        } catch (err) {
          // Role lookup failed, use default
        }
      }
      
      res.status(200).json({
        success: true,
        data: {
          user: {
            id: user._id || user.id,
            email: user.email,
            username: user.username,
            role: role
          }
        }
      });
    } catch (error) {
      res.status(401).json({
        success: false,
        message: error.message || 'Invalid token'
      });
    }
  }
);

/**
 * @swagger
 * /auth/sessions:
 *   get:
 *     summary: Get user's active sessions
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of active sessions
 */
router.get('/sessions',
  rateLimitSession,
  async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          message: 'Access token required'
        });
      }
      
      const token = authHeader.substring(7);
      const jwtSecret = getJwtSecret();
      const tokenData = verifyAccessToken(token, jwtSecret);
      const userId = tokenData.sub;
      
      const sessions = await sessionService.getUserSessions(userId);
      
      res.status(200).json({
        success: true,
        data: { sessions }
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message: error.message
      });
    }
  }
);

module.exports = router;
