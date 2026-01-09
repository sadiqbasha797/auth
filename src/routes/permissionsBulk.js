const express = require('express');
const Joi = require('joi');
const { authenticateToken } = require('../middleware/authMiddleware');
const {
  bulkGrantPermissions,
  bulkRevokePermissions,
  bulkValidateOverrides,
  getBulkUserPermissions
} = require('../services/permissionService');
const { rateLimitAdminMutation, rateLimitRead } = require('../middleware/rateLimit');

const router = express.Router();

// Validation schemas
const bulkGrantSchema = Joi.object({
  requests: Joi.array().items(
    Joi.object({
      user_id: Joi.string().required(),
      page_id: Joi.string().required(),
      element_ids: Joi.array().items(Joi.string()).optional()
    })
  ).min(1).max(100).required()
});

const bulkRevokeSchema = Joi.object({
  requests: Joi.array().items(
    Joi.object({
      user_id: Joi.string().required(),
      page_id: Joi.string().required(),
      element_ids: Joi.array().items(Joi.string()).optional()
    })
  ).min(1).max(100).required()
});

const bulkValidateSchema = Joi.object({
  requests: Joi.array().items(
    Joi.object({
      page_id: Joi.string().required(),
      element_ids: Joi.array().items(Joi.string()).optional()
    })
  ).min(1).max(100).required()
});

const bulkGetPermissionsSchema = Joi.object({
  user_ids: Joi.array().items(Joi.string()).min(1).max(50).required()
});

/**
 * POST /permissions/bulk/grant
 * Bulk grant permissions to multiple users
 */
router.post('/bulk/grant', authenticateToken, rateLimitAdminMutation, async (req, res) => {
  try {
    // Check admin permissions
    if (!req.user.role_id || !process.env.ADMIN_ROLE_IDS?.split(',').includes(req.user.role_id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions for bulk operations'
      });
    }

    const { error, value } = bulkGrantSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { requests } = value;
    const adminId = req.user.id;

    const result = await bulkGrantPermissions(requests, adminId);

    res.status(200).json({
      success: true,
      message: 'Bulk grant operation completed',
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

/**
 * POST /permissions/bulk/revoke
 * Bulk revoke permissions from multiple users
 */
router.post('/bulk/revoke', authenticateToken, rateLimitAdminMutation, async (req, res) => {
  try {
    // Check admin permissions
    if (!req.user.role_id || !process.env.ADMIN_ROLE_IDS?.split(',').includes(req.user.role_id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions for bulk operations'
      });
    }

    const { error, value } = bulkRevokeSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { requests } = value;
    const adminId = req.user.id;

    const result = await bulkRevokePermissions(requests, adminId);

    res.status(200).json({
      success: true,
      message: 'Bulk revoke operation completed',
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

/**
 * POST /permissions/bulk/validate
 * Bulk validate permission overrides
 */
router.post('/bulk/validate', authenticateToken, rateLimitRead, async (req, res) => {
  try {
    // Check admin permissions
    if (!req.user.role_id || !process.env.ADMIN_ROLE_IDS?.split(',').includes(req.user.role_id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions for bulk operations'
      });
    }

    const { error, value } = bulkValidateSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { requests } = value;

    const result = await bulkValidateOverrides(requests);

    res.status(200).json({
      success: true,
      message: 'Bulk validation completed',
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

/**
 * POST /permissions/bulk/get
 * Get permissions for multiple users
 */
router.post('/bulk/get', authenticateToken, rateLimitRead, async (req, res) => {
  try {
    // Check admin permissions
    if (!req.user.role_id || !process.env.ADMIN_ROLE_IDS?.split(',').includes(req.user.role_id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions for bulk operations'
      });
    }

    const { error, value } = bulkGetPermissionsSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { user_ids } = value;

    const result = await getBulkUserPermissions(user_ids);

    res.status(200).json({
      success: true,
      message: 'Bulk permissions retrieval completed',
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
