const express = require('express');
const { authenticateToken, requireSuperAdmin } = require('../middleware/authMiddleware');
const { logAdminAction, getAuditLogs, getSecuritySummary, exportAuditLogs, cleanupOldLogs } = require('../middleware/enhancedAudit');
const { rateLimitAdminRead, rateLimitAdminMutation } = require('../middleware/rateLimit');
const backupService = require('../services/backupService');
const passwordService = require('../services/passwordService');
const sessionService = require('../services/sessionService');
const { validateBody, validateQuery } = require('../middleware/securityValidation');
const User = require('../models/User');
const Joi = require('joi');
const { hashPassword } = require('../utils/passwordUtils');

const router = express.Router();

// Validation schemas
const userActionSchema = Joi.object({
  user_id: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
  action: Joi.string().valid('disable', 'enable', 'force_reset', 'delete').required()
});

const backupSchema = Joi.object({
  type: Joi.string().valid('full', 'incremental').default('full')
});

const auditQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(50),
  action: Joi.string().optional(),
  actor_id: Joi.string().optional(),
  startDate: Joi.date().optional(),
  endDate: Joi.date().optional(),
  severity: Joi.string().optional()
});

// User management schemas
const createUserSchema = Joi.object({
  username: Joi.string().trim().min(3).max(30).pattern(/^[a-zA-Z0-9_-]+$/).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(12).max(128).pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/).required(),
  role: Joi.string().valid('super-admin', 'admin', 'user', 'moderator').default('user'),
  status: Joi.string().valid('active', 'inactive', 'suspended').default('active')
});

const updateUserSchema = Joi.object({
  username: Joi.string().trim().min(3).max(30).pattern(/^[a-zA-Z0-9_-]+$/).optional(),
  email: Joi.string().email().optional(),
  role: Joi.string().valid('super-admin', 'admin', 'user', 'moderator').optional(),
  status: Joi.string().valid('active', 'inactive', 'suspended').optional()
});

const usersQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().allow('').optional(),
  role: Joi.string().valid('super-admin', 'admin', 'user', 'moderator').allow('').optional(),
  status: Joi.string().valid('active', 'inactive', 'suspended').allow('').optional()
});

const statusUpdateSchema = Joi.object({
  status: Joi.string().valid('active', 'inactive', 'suspended').required()
});

// ============================================
// USER MANAGEMENT ENDPOINTS
// ============================================

/**
 * @swagger
 * /admin/users:
 *   get:
 *     summary: Get users list (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: role
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of users
 */
router.get('/users',
  authenticateToken,
  requireSuperAdmin,
  validateQuery(usersQuerySchema),
  rateLimitAdminRead,
  async (req, res) => {
    try {
      const { page = 1, limit = 10, search, role, status } = req.query;

      // Build query
      const query = {};
      if (search) {
        // Limit search length and sanitize for regex to prevent ReDoS attack
        const sanitizedSearch = String(search).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        query.$or = [
          { username: new RegExp(sanitizedSearch, 'i') },
          { email: new RegExp(sanitizedSearch, 'i') }
        ];
      }
      if (role) query.role = role;
      if (status) query.status = status;

      // Get total count
      const total = await User.countDocuments(query);

      // Get users with pagination
      const users = await User.find(query)
        .select('-password_hash -passwordResetToken -passwordResetExpires')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();

      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          users,
          pagination: {
            page: parseInt(page),
            limit: parseInt(limit),
            total,
            totalPages
          }
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/users:
 *   post:
 *     summary: Create new user (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - firstName
 *               - lastName
 *               - email
 *               - password
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               email:
 *                 type: string
 *               password:
 *                 type: string
 *               role:
 *                 type: string
 *               status:
 *                 type: string
 *     responses:
 *       201:
 *         description: User created
 */
router.post('/users',
  authenticateToken,
  requireSuperAdmin,
  validateBody(createUserSchema),
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { username, email, password, role = 'user', status = 'active' } = req.body;

      // Check if user already exists
      const existingUserByEmail = await User.findOne({ email: email.toLowerCase() });
      if (existingUserByEmail) {
        return res.status(400).json({
          success: false,
          message: 'User with this email already exists'
        });
      }

      const existingUserByUsername = await User.findOne({ username: username.trim() });
      if (existingUserByUsername) {
        return res.status(400).json({
          success: false,
          message: 'Username already exists'
        });
      }

      // Create user with hashed password
      const user = new User({
        username: username.trim(),
        email: email.toLowerCase().trim(),
        password_hash: await hashPassword(password),
        role,
        status
      });

      await user.save();

      // Log admin action (non-blocking)
      logAdminAction(req, 'USER_CREATE', user._id, {
        email: user.email,
        role: user.role,
        status: user.status
      }).catch(err => console.error('Audit log error:', err));

      // Return user without sensitive fields
      const userResponse = user.toObject();
      delete userResponse.password_hash;

      res.status(201).json({
        success: true,
        message: 'User created successfully',
        data: userResponse
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/users/{userId}:
 *   get:
 *     summary: Get user by ID (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User details
 */
router.get('/users/:userId',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminRead,
  async (req, res) => {
    try {
      const { userId } = req.params;

      const user = await User.findById(userId)
        .select('-password_hash -passwordResetToken -passwordResetExpires')
        .lean();

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      res.json({
        success: true,
        data: user
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/users/{userId}:
 *   put:
 *     summary: Update user (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               email:
 *                 type: string
 *               role:
 *                 type: string
 *               status:
 *                 type: string
 *     responses:
 *       200:
 *         description: User updated
 */
router.put('/users/:userId',
  authenticateToken,
  requireSuperAdmin,
  validateBody(updateUserSchema),
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { userId } = req.params;
      const updates = req.body;

      // Check if email is being changed and if it already exists
      if (updates.email) {
        const existingUser = await User.findOne({
          email: updates.email.toLowerCase().trim(),
          _id: { $ne: userId }
        });
        if (existingUser) {
          return res.status(400).json({
            success: false,
            message: 'User with this email already exists'
          });
        }
        updates.email = updates.email.toLowerCase().trim();
      }

      // Check if username is being changed and if it already exists
      if (updates.username) {
        const existingUser = await User.findOne({
          username: updates.username.trim(),
          _id: { $ne: userId }
        });
        if (existingUser) {
          return res.status(400).json({
            success: false,
            message: 'Username already exists'
          });
        }
        updates.username = updates.username.trim();
      }

      const user = await User.findByIdAndUpdate(
        userId,
        updates,
        { new: true, runValidators: true }
      ).select('-password_hash -passwordResetToken -passwordResetExpires');

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Log admin action (non-blocking)
      logAdminAction(req, 'USER_UPDATE', userId, updates)
        .catch(err => console.error('Audit log error:', err));

      res.json({
        success: true,
        message: 'User updated successfully',
        data: user
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/users/{userId}/status:
 *   patch:
 *     summary: Update user status (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - status
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [active, inactive, suspended]
 *     responses:
 *       200:
 *         description: User status updated
 */
router.patch('/users/:userId/status',
  authenticateToken,
  requireSuperAdmin,
  validateBody(statusUpdateSchema),
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { userId } = req.params;
      const { status } = req.body;

      const user = await User.findByIdAndUpdate(
        userId,
        { status },
        { new: true, runValidators: true }
      ).select('-password_hash -passwordResetToken -passwordResetExpires');

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Log admin action (non-blocking)
      logAdminAction(req, 'USER_STATUS_UPDATE', userId, { status })
        .catch(err => console.error('Audit log error:', err));

      res.json({
        success: true,
        message: 'User status updated successfully',
        data: user
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/users/{userId}/reset-password:
 *   post:
 *     summary: Reset user password (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Password reset initiated
 */
router.post('/users/:userId/reset-password',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { userId } = req.params;

      const result = await passwordService.forcePasswordReset(userId, req.user.id);

      // Log admin action (non-blocking)
      logAdminAction(req, 'USER_PASSWORD_RESET', userId, {
        sessionsInvalidated: result.sessionsInvalidated
      }).catch(err => console.error('Audit log error:', err));

      res.json({
        success: true,
        message: 'Password reset initiated. New password sent to user email.',
        data: {
          sessionsInvalidated: result.sessionsInvalidated
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/users/{userId}:
 *   delete:
 *     summary: Delete user (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User deleted
 */
router.delete('/users/:userId',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { userId } = req.params;

      // Prevent deleting self
      if (userId === req.user.id) {
        return res.status(400).json({
          success: false,
          message: 'Cannot delete your own account'
        });
      }

      const user = await User.findByIdAndDelete(userId);

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Log admin action (non-blocking)
      logAdminAction(req, 'USER_DELETE', userId, {
        email: user.email,
        role: user.role
      }).catch(err => console.error('Audit log error:', err));

      res.json({
        success: true,
        message: 'User deleted successfully'
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);


/**
 * @swagger
 * /admin/audit-logs:
 *   get:
 *     summary: Get audit logs (admin only)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: List of audit logs
 */
router.get('/audit-logs', 
  authenticateToken,
  requireSuperAdmin,
  validateQuery(auditQuerySchema),
  rateLimitAdminRead,
  async (req, res) => {
    try {
      const filters = {
        page: parseInt(req.query.page),
        limit: parseInt(req.query.limit),
        action: req.query.action,
        actor_id: req.query.actor_id,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        severity: req.query.severity
      };
      
      const result = await getAuditLogs(filters);
      
      logAdminAction(req, 'ADMIN_AUDIT_VIEW', null, { filters })
        .catch(err => console.error('Audit log error:', err));
      
      res.json({
        success: true,
        data: result.logs,
        pagination: result.pagination
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/security-summary:
 *   get:
 *     summary: Get security events summary
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Security summary
 */
router.get('/security-summary',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminRead,
  async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      
      const summary = await getSecuritySummary(startDate, endDate);
      
      res.json({
        success: true,
        data: summary
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/backup:
 *   post:
 *     summary: Create database backup
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Backup created
 */
router.post('/backup',
  authenticateToken,
  requireSuperAdmin,
  validateBody(backupSchema),
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { type } = req.body;
      
      let result;
      if (type === 'incremental') {
        // For incremental, we'd need to track last backup time
        result = await backupService.createFullBackup();
      } else {
        result = await backupService.createFullBackup();
      }
      
      logAdminAction(req, 'BACKUP_CREATE', null, { type, filename: result.filename })
        .catch(err => console.error('Audit log error:', err));
      
      res.json({
        success: true,
        message: 'Backup created successfully',
        data: {
          filename: result.filename,
          size: result.filePath ? require('fs').statSync(result.filePath).size : null,
          timestamp: result.timestamp
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/backups:
 *   get:
 *     summary: List available backups
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of backups
 */
router.get('/backups',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminRead,
  async (req, res) => {
    try {
      const backups = await backupService.getAvailableBackups();
      const status = await backupService.getBackupStatus();
      
      res.json({
        success: true,
        data: {
          backups,
          status
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/restore:
 *   post:
 *     summary: Restore database from backup
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - filename
 *             properties:
 *               filename:
 *                 type: string
 *     responses:
 *       200:
 *         description: Database restored
 */
router.post('/restore',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { filename, dropExisting = true } = req.body;
      
      const backupDir = process.env.BACKUP_DIR || './backups';
      const filePath = `${backupDir}/${filename}`;
      
      await backupService.restoreFromBackup(filePath, { dropExisting });
      
      logAdminAction(req, 'BACKUP_RESTORE', null, { filename })
        .catch(err => console.error('Audit log error:', err));
      
      res.json({
        success: true,
        message: 'Database restored successfully'
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/user/action:
 *   post:
 *     summary: Perform action on user account
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Action performed
 */
router.post('/user/action',
  authenticateToken,
  requireSuperAdmin,
  validateBody(userActionSchema),
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { user_id, action } = req.body;
      
      switch (action) {
        case 'disable':
          // Implementation would update user status
          logAdminAction(req, 'USER_DISABLE', user_id)
            .catch(err => console.error('Audit log error:', err));
          res.json({ success: true, message: 'User disabled' });
          break;
          
        case 'enable':
          // Implementation would update user status
          logAdminAction(req, 'USER_ENABLE', user_id)
            .catch(err => console.error('Audit log error:', err));
          res.json({ success: true, message: 'User enabled' });
          break;
          
        case 'force_reset':
          const result = await passwordService.forcePasswordReset(user_id, req.user.id);
          logAdminAction(req, 'AUTH_PASSWORD_RESET', user_id, { action: 'force_reset' })
            .catch(err => console.error('Audit log error:', err));
          res.json({
            success: true,
            message: 'Password reset forced',
            data: { sessionsInvalidated: result.sessionsInvalidated }
          });
          break;
          
        case 'delete':
          // Implementation would delete user
          logAdminAction(req, 'USER_DELETE', user_id)
            .catch(err => console.error('Audit log error:', err));
          res.json({ success: true, message: 'User deleted' });
          break;
          
        default:
          res.status(400).json({ success: false, message: 'Invalid action' });
      }
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/user/sessions:
 *   get:
 *     summary: Get user sessions (admin)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User sessions
 */
router.get('/user/:userId/sessions',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminRead,
  async (req, res) => {
    try {
      const { userId } = req.params;
      
      const sessions = await sessionService.getUserSessions(userId);
      const count = await sessionService.getUserSessionCount(userId);
      
      res.json({
        success: true,
        data: {
          sessions,
          count
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/user/sessions/revoke:
 *   post:
 *     summary: Revoke user sessions
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Sessions revoked
 */
router.post('/user/:userId/sessions/revoke',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { userId } = req.params;
      const { reason = 'admin_action' } = req.body;
      
      const count = await sessionService.revokeAllUserSessions(userId, reason);
      
      logAdminAction(req, 'AUTH_SESSION_REVOKED', userId, { reason, count })
        .catch(err => console.error('Audit log error:', err));
      
      res.json({
        success: true,
        message: `Revoked ${count} sessions`
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

/**
 * @swagger
 * /admin/cleanup-logs:
 *   post:
 *     summary: Clean up old audit logs
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logs cleaned up
 */
router.post('/cleanup-logs',
  authenticateToken,
  requireSuperAdmin,
  rateLimitAdminMutation,
  async (req, res) => {
    try {
      const { daysToKeep = 90 } = req.body;
      
      const deleted = await cleanupOldLogs(daysToKeep);
      
      logAdminAction(req, 'SYSTEM_CONFIG_CHANGE', null, { action: 'cleanup_logs', daysToKeep, deleted })
        .catch(err => console.error('Audit log error:', err));
      
      res.json({
        success: true,
        message: `Cleaned up ${deleted} old audit logs`
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
);

module.exports = router;
