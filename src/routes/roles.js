const express = require('express');
const Joi = require('joi');
const mongoose = require('mongoose');
const { authenticateToken, requireSuperAdmin } = require('../middleware/authMiddleware');
const { createAuditLog } = require('../middleware/auditMiddleware');
const { rateLimitAdminMutation, rateLimitRead } = require('../middleware/rateLimit');
const Role = require('../models/Role');

const router = express.Router();

// Validation schemas
const createRoleSchema = Joi.object({
  name: Joi.string().required().max(50),
  description: Joi.string().required().max(200),
  permissions: Joi.object({
    pages: Joi.array().items(
      Joi.object({
        page_id: Joi.string().required(),
        access: Joi.boolean().default(false),
        elements: Joi.array().items(Joi.string()) // Element keys are strings
      })
    ).default([])
  }).default({ pages: [] })
});

/**
 * Convert string IDs to MongoDB ObjectIds in permissions object
 */
function convertPermissionsToObjectIds(permissions) {
  if (!permissions || !permissions.pages) {
    return { pages: [] };
  }
  
  return {
    pages: permissions.pages.map(page => ({
      page_id: new mongoose.Types.ObjectId(page.page_id),
      access: page.access || false,
      elements: Array.isArray(page.elements) ? page.elements.map(el => new mongoose.Types.ObjectId(el)) : []
    }))
  };
}

// Create a new role
router.post('/', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    console.log('=== POST /roles ===');
    console.log('Request body:', JSON.stringify(req.body, null, 2));
    
    // Sanitize permissions object to ensure pages is always an array
    if (req.body.permissions) {
      if (!Array.isArray(req.body.permissions.pages)) {
        // If it's an object with numeric keys (like {"0": {...}, "1": {...}}), convert to array
        if (req.body.permissions.pages && typeof req.body.permissions.pages === 'object') {
          const pagesObj = req.body.permissions.pages;
          const pagesArray = [];
          Object.keys(pagesObj).sort((a, b) => parseInt(a) - parseInt(b)).forEach(key => {
            if (pagesObj[key] !== undefined) {
              let page = pagesObj[key];
              // Also handle elements if it's an object with numeric keys
              if (page.elements && typeof page.elements === 'object' && !Array.isArray(page.elements)) {
                const elementsObj = page.elements;
                const elementsArray = [];
                Object.keys(elementsObj).sort((a, b) => parseInt(a) - parseInt(b)).forEach(elKey => {
                  if (elementsObj[elKey] !== undefined) {
                    elementsArray.push(elementsObj[elKey]);
                  }
                });
                page = { ...page, elements: elementsArray };
              }
              pagesArray.push(page);
            }
          });
          req.body.permissions.pages = pagesArray;
        } else {
          req.body.permissions.pages = [];
        }
      } else {
        // Even if pages is an array, check if individual page elements need conversion
        req.body.permissions.pages = req.body.permissions.pages.map(page => {
          if (page.elements && typeof page.elements === 'object' && !Array.isArray(page.elements)) {
            const elementsObj = page.elements;
            const elementsArray = [];
            Object.keys(elementsObj).sort((a, b) => parseInt(a) - parseInt(b)).forEach(elKey => {
              if (elementsObj[elKey] !== undefined) {
                elementsArray.push(elementsObj[elKey]);
              }
            });
            return { ...page, elements: elementsArray };
          }
          return page;
        });
      }
    } else {
      req.body.permissions = { pages: [] };
    }

    const { error, value } = createRoleSchema.validate(req.body);
    if (error) {
      console.log('Validation error:', error.details[0].message);
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { name, description, permissions } = value;
    console.log('Validated permissions:', JSON.stringify(permissions, null, 2));

    // Check if role with this name already exists
    const existingRole = await Role.findOne({ name });
    if (existingRole) {
      return res.status(400).json({
        success: false,
        message: 'Role with this name already exists'
      });
    }

    // Convert string IDs to ObjectIds
    const permissionsWithObjectIds = convertPermissionsToObjectIds(permissions);
    console.log('Converted permissions (with ObjectIds):', JSON.stringify(permissionsWithObjectIds, null, 2));

    const role = new Role({
      name,
      description,
      permissions: permissionsWithObjectIds
    });

    await role.save();

    console.log('Created role with permissions:', role.permissions);
    console.log('=== POST /roles complete ===\n');

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'CREATE_ROLE',
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(201).json({
      success: true,
      data: role
    });
  } catch (error) {
    console.error('Error creating role:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get a single role by ID
router.get('/:id', authenticateToken, rateLimitRead, async (req, res) => {
  try {
    const { id } = req.params;
    
    const role = await Role.findById(id).select('_id name description permissions createdAt updatedAt').lean();
    
    if (!role) {
      return res.status(404).json({
        success: false,
        message: 'Role not found'
      });
    }
    
    res.status(200).json({
      success: true,
      data: role
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get all roles with pagination
router.get('/', authenticateToken, rateLimitRead, async (req, res) => {
  try {
    // Parse pagination parameters
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    
    // Execute queries in parallel for better performance
    const [roles, total] = await Promise.all([
      Role.find({})
        .select('_id name description createdAt updatedAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Role.countDocuments({})
    ]);
    
    res.status(200).json({
      success: true,
      data: roles,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
        hasPrevPage: page > 1
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Update a role
router.put('/:id', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    const { id } = req.params;

    // Sanitize permissions object to ensure pages is always an array
    if (req.body.permissions) {
      if (!Array.isArray(req.body.permissions.pages)) {
        // If it's an object with numeric keys (like {"0": {...}, "1": {...}}), convert to array
        if (req.body.permissions.pages && typeof req.body.permissions.pages === 'object') {
          const pagesObj = req.body.permissions.pages;
          const pagesArray = [];
          Object.keys(pagesObj).sort((a, b) => parseInt(a) - parseInt(b)).forEach(key => {
            if (pagesObj[key] !== undefined) {
              let page = pagesObj[key];
              // Also handle elements if it's an object with numeric keys
              if (page.elements && typeof page.elements === 'object' && !Array.isArray(page.elements)) {
                const elementsObj = page.elements;
                const elementsArray = [];
                Object.keys(elementsObj).sort((a, b) => parseInt(a) - parseInt(b)).forEach(elKey => {
                  if (elementsObj[elKey] !== undefined) {
                    elementsArray.push(elementsObj[elKey]);
                  }
                });
                page = { ...page, elements: elementsArray };
              }
              pagesArray.push(page);
            }
          });
          req.body.permissions.pages = pagesArray;
        } else {
          req.body.permissions.pages = [];
        }
      } else {
        // Even if pages is an array, check if individual page elements need conversion
        req.body.permissions.pages = req.body.permissions.pages.map(page => {
          if (page.elements && typeof page.elements === 'object' && !Array.isArray(page.elements)) {
            const elementsObj = page.elements;
            const elementsArray = [];
            Object.keys(elementsObj).sort((a, b) => parseInt(a) - parseInt(b)).forEach(elKey => {
              if (elementsObj[elKey] !== undefined) {
                elementsArray.push(elementsObj[elKey]);
              }
            });
            return { ...page, elements: elementsArray };
          }
          return page;
        });
      }
    } else {
      req.body.permissions = { pages: [] };
    }

    const { error, value } = createRoleSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message
      });
    }

    const { name, description, permissions } = value;

    // Convert string IDs to ObjectIds
    const permissionsWithObjectIds = convertPermissionsToObjectIds(permissions);

    const role = await Role.findByIdAndUpdate(
      id,
      { name, description, permissions: permissionsWithObjectIds },
      { new: true, runValidators: true }
    );

    if (!role) {
      return res.status(404).json({
        success: false,
        message: 'Role not found'
      });
    }

    console.log('Updated role with permissions:', role.permissions);

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'UPDATE_ROLE',
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(200).json({
      success: true,
      data: role
    });
  } catch (error) {
    console.error('Error updating role:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Delete a role
router.delete('/:id', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    const { id } = req.params;

    const role = await Role.findByIdAndDelete(id);

    if (!role) {
      return res.status(404).json({
        success: false,
        message: 'Role not found'
      });
    }

    // Prevent deleting super-admin role
    if (role.name === 'super-admin') {
      return res.status(403).json({
        success: false,
        message: 'Cannot delete super-admin role'
      });
    }

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'DELETE_ROLE',
      details: { deleted_role_id: id, role_name: role.name },
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(200).json({
      success: true,
      message: 'Role deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
