const express = require('express');
const Joi = require('joi');
const { authenticateToken, requireSuperAdmin } = require('../middleware/authMiddleware');
const { createAuditLog } = require('../middleware/auditMiddleware');
const { rateLimitRegistry, rateLimitAdminMutation } = require('../middleware/rateLimit');
const { sanitizeObject } = require('../utils/sanitizationUtils');
const Page = require('../models/Page');
const Element = require('../models/Element');
const Role = require('../models/Role');

const router = express.Router();

// Helper function to grant page access to super-admin and admin roles
async function grantPageAccessToAdminRoles(pageId) {
  try {
    // Find super-admin and admin roles
    const adminRoles = await Role.find({
      $or: [{ name: 'super-admin' }, { name: 'admin' }]
    });

    if (adminRoles.length > 0) {
      // Update each admin role to include the new page with access
      for (const role of adminRoles) {
        // Check if the page is already in the role's permissions
        const existingPagePermission = role.permissions.pages.find(
          p => p.page_id.toString() === pageId.toString()
        );

        if (!existingPagePermission) {
          // Add the new page to the role's permissions with access enabled
          role.permissions.pages.push({
            page_id: pageId,
            access: true,
            elements: [] // Initially no specific elements granted, meaning all elements are accessible if page access is granted
          });
          
          await role.save();
        }
      }
    }
  } catch (error) {
    console.error('Error granting page access to admin roles:', error);
  }
}

// Helper function to grant element access to super-admin and admin roles
async function grantElementAccessToAdminRoles(elementId, pageId) {
 try {
    // Find super-admin and admin roles
    const adminRoles = await Role.find({
      $or: [{ name: 'super-admin' }, { name: 'admin' }]
    });

    if (adminRoles.length > 0) {
      // Update each admin role to include the new element in the corresponding page
      for (const role of adminRoles) {
        // Find the page permission in the role
        const pagePermission = role.permissions.pages.find(
          p => p.page_id.toString() === pageId.toString()
        );

        if (pagePermission) {
          // Check if the element is already in the page's element permissions
          const elementExists = pagePermission.elements.some(
            el => el.toString() === elementId.toString()
          );

          if (!elementExists) {
            // Add the element to the page's element permissions
            pagePermission.elements.push(elementId);
            await role.save();
          }
        } else {
          // If page permission doesn't exist, create it with the element
          role.permissions.pages.push({
            page_id: pageId,
            access: true, // Enable page access since it's a new element
            elements: [elementId]
          });
          await role.save();
        }
      }
    }
  } catch (error) {
    console.error('Error granting element access to admin roles:', error);
  }
}

// Get all pages with pagination
router.get('/pages', authenticateToken, rateLimitRegistry, async (req, res) => {
  try {
    // Parse pagination parameters
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    
    // Execute queries in parallel for better performance
    const [pages, total] = await Promise.all([
      Page.find({})
        .select('_id key description createdAt updatedAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Page.countDocuments({})
    ]);
    
    res.status(200).json({
      success: true,
      data: pages,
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

// Get all pages with their elements (for roles permission configuration)
router.get('/pages-with-elements', authenticateToken, rateLimitRegistry, async (req, res) => {
  try {
    // Get all pages
    const pages = await Page.find({}).select('_id key description').lean();
    
    // Get all elements
    const elements = await Element.find({}).select('_id page_id key description').lean();
    
    // Group elements by page_id
    const elementsByPage = {};
    elements.forEach(element => {
      const pageId = element.page_id.toString();
      if (!elementsByPage[pageId]) {
        elementsByPage[pageId] = [];
      }
      elementsByPage[pageId].push({
        _id: element._id.toString(),
        id: element.key,
        name: element.description || element.key
      });
    });
    
    // Combine pages with their elements
    const pagesWithElements = pages.map(page => ({
      _id: page._id.toString(),
      id: page.key,
      name: page.key.charAt(0).toUpperCase() + page.key.slice(1).replace(/-/g, ' '),
      key: page.key,
      description: page.description,
      elements: elementsByPage[page._id.toString()] || []
    }));
    
    res.status(200).json({
      success: true,
      data: pagesWithElements
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get elements for a specific page with pagination
router.get('/pages/:pageId/elements', authenticateToken, rateLimitRegistry, async (req, res) => {
  try {
    const { pageId } = req.params;
    
    // Parse pagination parameters
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    
    // Execute queries in parallel for better performance
    const [elements, total] = await Promise.all([
      Element.find({ page_id: pageId })
        .select('_id key description createdAt updatedAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Element.countDocuments({ page_id: pageId })
    ]);
    
    res.status(200).json({
      success: true,
      data: elements,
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

// Create a new page (super admin only)
router.post('/pages', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    // Sanitize input
    const sanitizedData = sanitizeObject(req.body, {
      key: 'string',
      description: 'string'
    });

    const { key, description } = sanitizedData;

    if (!key || !description) {
      return res.status(400).json({
        success: false,
        message: 'Key and description are required'
      });
    }

    // Check if page with this key already exists
    const existingPage = await Page.findOne({ key });
    if (existingPage) {
      return res.status(400).json({
        success: false,
        message: 'Page with this key already exists'
      });
    }

    const page = new Page({
      key,
      description
    });

    await page.save();

    // Automatically grant access to super-admin and admin roles
    await grantPageAccessToAdminRoles(page._id);

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'CREATE_PAGE',
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(201).json({
      success: true,
      data: page
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Delete a page (super admin only)
router.delete('/pages/:pageId', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    const { pageId } = req.params;

    // Check if page exists
    const page = await Page.findById(pageId);
    if (!page) {
      return res.status(404).json({
        success: false,
        message: 'Page not found'
      });
    }

    // Delete all elements associated with this page first
    await Element.deleteMany({ page_id: pageId });

    // Delete the page
    await Page.findByIdAndDelete(pageId);

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'DELETE_PAGE',
      page_id: pageId,
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(200).json({
      success: true,
      message: 'Page deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Delete an element (super admin only)
router.delete('/elements/:elementId', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    const { elementId } = req.params;

    // Check if element exists
    const element = await Element.findById(elementId);
    if (!element) {
      return res.status(404).json({
        success: false,
        message: 'Element not found'
      });
    }

    const pageId = element.page_id;

    // Delete the element
    await Element.findByIdAndDelete(elementId);

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'DELETE_ELEMENT',
      page_id: pageId,
      element_id: elementId,
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(200).json({
      success: true,
      message: 'Element deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Update a page (super admin only)
router.put('/pages/:pageId', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    const { pageId } = req.params;

    // Sanitize input
    const sanitizedData = sanitizeObject(req.body, {
      key: 'string',
      description: 'string'
    });

    const { key, description } = sanitizedData;

    if (!key || !description) {
      return res.status(400).json({
        success: false,
        message: 'Key and description are required'
      });
    }

    // Check if page exists
    const page = await Page.findById(pageId);
    if (!page) {
      return res.status(404).json({
        success: false,
        message: 'Page not found'
      });
    }

    // Check if key is being changed and if new key already exists
    if (key !== page.key) {
      const existingPage = await Page.findOne({ key });
      if (existingPage) {
        return res.status(400).json({
          success: false,
          message: 'Page with this key already exists'
        });
      }
    }

    // Update the page
    page.key = key;
    page.description = description;
    await page.save();

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'UPDATE_PAGE',
      page_id: pageId,
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(200).json({
      success: true,
      data: page
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Create a new element (super admin only)
router.post('/elements', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    // Sanitize input
    const sanitizedData = sanitizeObject(req.body, {
      page_id: 'string',
      key: 'string',
      description: 'string'
    });

    const { page_id, key, description } = sanitizedData;

    if (!page_id || !key || !description) {
      return res.status(400).json({
        success: false,
        message: 'Page ID, key, and description are required'
      });
    }

    // Check if page exists
    const page = await Page.findById(page_id);
    if (!page) {
      return res.status(404).json({
        success: false,
        message: 'Page not found'
      });
    }

    // Check if element with this key already exists for this page
    const existingElement = await Element.findOne({ page_id, key });
    if (existingElement) {
      return res.status(400).json({
        success: false,
        message: 'Element with this key already exists for this page'
      });
    }

    const element = new Element({
      page_id,
      key,
      description
    });

    await element.save();

    // Automatically grant access to super-admin and admin roles
    await grantElementAccessToAdminRoles(element._id, page_id);

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'CREATE_ELEMENT',
      page_id: page_id,
      element_id: element._id,
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(201).json({
      success: true,
      data: element
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Update an element (super admin only)
router.put('/elements/:elementId', authenticateToken, requireSuperAdmin, rateLimitAdminMutation, async (req, res) => {
  try {
    const { elementId } = req.params;

    // Sanitize input
    const sanitizedData = sanitizeObject(req.body, {
      key: 'string',
      description: 'string'
    });

    const { key, description } = sanitizedData;

    if (!key || !description) {
      return res.status(400).json({
        success: false,
        message: 'Key and description are required'
      });
    }

    // Check if element exists
    const element = await Element.findById(elementId);
    if (!element) {
      return res.status(404).json({
        success: false,
        message: 'Element not found'
      });
    }

    // Check if key is being changed and if new key already exists for this page
    if (key !== element.key) {
      const existingElement = await Element.findOne({ page_id: element.page_id, key });
      if (existingElement) {
        return res.status(400).json({
          success: false,
          message: 'Element with this key already exists for this page'
        });
      }
    }

    // Update the element
    element.key = key;
    element.description = description;
    await element.save();

    // Create audit log
    await createAuditLog({
      actor_id: req.user.id,
      action: 'UPDATE_ELEMENT',
      page_id: element.page_id,
      element_id: elementId,
      ip: req.ip || req.connection.remoteAddress,
      user_agent: req.get('User-Agent')
    });

    res.status(200).json({
      success: true,
      data: element
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
