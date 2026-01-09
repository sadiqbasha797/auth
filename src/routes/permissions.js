const express = require('express');
const Joi = require('joi');
const { authenticateToken, requireSuperAdmin } = require('../middleware/authMiddleware');
const { 
  getUserEffectivePermissions, 
  hasPageAccess, 
  hasElementAccess, 
 getUserAccessiblePages,
  validateOverrideAgainstRegistry
} = require('../services/permissionService');
const { 
  secureGrantPageAccess,
  secureRevokePageAccess,
  secureGrantElementAccess,
  secureRevokeElementAccess
} = require('../services/adminPermissionService');
const { createAuditLog } = require('../middleware/auditMiddleware');
const { rateLimitAdminMutation, rateLimitRead } = require('../middleware/rateLimit');
const User = require('../models/User');
const Page = require('../models/Page');
const Element = require('../models/Element');
const PermissionOverride = require('../models/PermissionOverride');

const router = express.Router();

// Helper function to check if user is admin or super-admin
function isAdminUser(user) {
  // Check if user has super-admin role by name
  if (user.role === 'super-admin') {
    return true;
  }
  // Check if user's role_id is in ADMIN_ROLE_IDS
  if (user.role_id && process.env.ADMIN_ROLE_IDS?.split(',').includes(user.role_id.toString())) {
    return true;
  }
  return false;
}

// Validation schemas
const grantPageSchema = Joi.object({
  user_id: Joi.string().required(),
  page_id: Joi.string().required()
});

const revokePageSchema = Joi.object({
  user_id: Joi.string().required(),
  page_id: Joi.string().required()
});

const grantElementSchema = Joi.object({
  user_id: Joi.string().required(),
  page_id: Joi.string().required(),
  element_ids: Joi.array().items(Joi.string()).required()
});

const revokeElementSchema = Joi.object({
  user_id: Joi.string().required(),
  page_id: Joi.string().required(),
  element_ids: Joi.array().items(Joi.string()).required()
});

// Grant page access to user
router.post('/grant-page', authenticateToken, rateLimitAdminMutation, async (req, res) => {
  try {
    // Only users with admin permissions should be able to grant permissions
    if (!isAdminUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to grant page access'
      });
    }

    const { error, value } = grantPageSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { user_id, page_id } = value;

    // Validate that page exists
    const page = await Page.findById(page_id);
    if (!page) {
      return res.status(400).json({
        success: false,
        message: 'Page does not exist'
      });
    }

    // Use secure service function
    const result = await secureGrantPageAccess(
      req.user.id,
      user_id,
      page_id,
      req.ip || req.connection.remoteAddress,
      req.get('User-Agent')
    );

    res.status(200).json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Revoke page access from user
router.post('/revoke-page', authenticateToken, rateLimitAdminMutation, async (req, res) => {
  try {
    // Only users with admin permissions should be able to revoke permissions
    if (!isAdminUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to revoke page access'
      });
    }

    const { error, value } = revokePageSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { user_id, page_id } = value;

    // Validate that page exists
    const page = await Page.findById(page_id);
    if (!page) {
      return res.status(400).json({
        success: false,
        message: 'Page does not exist'
      });
    }

    // Use secure service function
    const result = await secureRevokePageAccess(
      req.user.id,
      user_id,
      page_id,
      req.ip || req.connection.remoteAddress,
      req.get('User-Agent')
    );

    res.status(200).json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Grant element access to user
router.post('/grant-element', authenticateToken, rateLimitAdminMutation, async (req, res) => {
  try {
    // Only users with admin permissions should be able to grant element access
    if (!isAdminUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to grant element access'
      });
    }

    const { error, value } = grantElementSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { user_id, page_id, element_ids } = value;

    // Validate the override against registry
    const validation = await validateOverrideAgainstRegistry(page_id, element_ids);
    if (!validation.isValid) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validation.errors
      });
    }

    // Use secure service function
    const result = await secureGrantElementAccess(
      req.user.id,
      user_id,
      page_id,
      element_ids,
      req.ip || req.connection.remoteAddress,
      req.get('User-Agent')
    );

    res.status(200).json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Revoke element access from user
router.post('/revoke-element', authenticateToken, rateLimitAdminMutation, async (req, res) => {
  try {
    // Only users with admin permissions should be able to revoke element access
    if (!isAdminUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to revoke element access'
      });
    }

    const { error, value } = revokeElementSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { user_id, page_id, element_ids } = value;

    // Validate the override against registry
    const validation = await validateOverrideAgainstRegistry(page_id, element_ids);
    if (!validation.isValid) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validation.errors
      });
    }

    // Use secure service function
    const result = await secureRevokeElementAccess(
      req.user.id,
      user_id,
      page_id,
      element_ids,
      req.ip || req.connection.remoteAddress,
      req.get('User-Agent')
    );

    res.status(200).json(result);
 } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
 }
});

// Get user's permissions
router.get('/:userId', authenticateToken, rateLimitRead, async (req, res) => {
  try {
    const { userId } = req.params;

    // Only allow users to see their own permissions or admins to see others
    if (req.user.id !== userId && !isAdminUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to view user permissions'
      });
    }

    const permissions = await getUserEffectivePermissions(userId);
    
    res.status(200).json({
      success: true,
      data: permissions
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;