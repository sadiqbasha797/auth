const Role = require('../models/Role');
const Page = require('../models/Page');
const Element = require('../models/Element');
const PermissionOverride = require('../models/PermissionOverride');
const User = require('../models/User');
const { 
  cacheUserPermissions, 
  getCachedUserPermissions, 
  invalidateUserPermissions,
  cacheRolePermissions,
  getCachedRolePermissions,
  invalidateRolePermissions
} = require('./cacheService');

/**
 * Get user's effective permissions by combining role permissions and overrides
 * Uses caching for improved performance
 * @param {string} userId - User ID to get permissions for
 * @returns {Object} - Effective permissions object
 */
const getUserEffectivePermissions = async (userId) => {
  try {
    // Try to get from cache first
    const cachedPermissions = await getCachedUserPermissions(userId);
    if (cachedPermissions) {
      return cachedPermissions;
    }
    
    // Fetch user, role, and overrides in parallel for better performance
    const [user, overrides] = await Promise.all([
      User.findById(userId).populate('role_id').lean(),
      PermissionOverride.find({ user_id: userId }).lean()
    ]);
    
    if (!user) {
      throw new Error('User not found');
    }

    // Get user's role permissions with caching - optimized to reduce calls
    let rolePermissions = { pages: [] };
    if (user.role_id) {
      const roleId = user.role_id._id.toString();
      const cachedRolePermissions = await getCachedRolePermissions(roleId);
      
      if (cachedRolePermissions) {
        rolePermissions = cachedRolePermissions;
      } else {
        // Fetch role with lean() for read-only operation
        const role = await Role.findById(roleId).lean();
        if (role) {
          rolePermissions = role.permissions;
          await cacheRolePermissions(roleId, rolePermissions);
        }
      }
    }
    
    // Resolve effective permissions by applying overrides to role permissions
    const effectivePermissions = resolveEffectivePermissions(rolePermissions, overrides);
    
    const result = {
      user_id: userId,
      role_id: user.role_id?._id || null,
      permissions: effectivePermissions
    };
    
    // Cache the result
    await cacheUserPermissions(userId, result);
    
    return result;
  } catch (error) {
    throw new Error(`Failed to get user permissions: ${error.message}`);
  }
};

/**
 * Resolve effective permissions by combining role permissions with overrides
 * @param {Object} rolePermissions - Base permissions from user's role
 * @param {Array} overrides - Permission overrides for the user
 * @returns {Object} - Effective permissions
 */
const resolveEffectivePermissions = (rolePermissions, overrides) => {
  // Start with role permissions as base
  const effectivePermissions = JSON.parse(JSON.stringify(rolePermissions));

  // Apply overrides to base permissions
  overrides.forEach(override => {
    const { page_id, type, elements } = override;

    // Find or create page entry in effective permissions
    let pageEntry = effectivePermissions.pages.find(p => 
      p.page_id.toString() === page_id.toString()
    );

    if (!pageEntry) {
      // Create new page entry if it doesn't exist
      pageEntry = {
        page_id: page_id,
        access: false,
        elements: []
      };
      effectivePermissions.pages.push(pageEntry);
    }

    if (type === 'grant') {
      // Grant access to page
      pageEntry.access = true;
      
      // Add elements to allowed list
      elements.forEach(elementId => {
        if (!pageEntry.elements.some(e => e.toString() === elementId.toString())) {
          pageEntry.elements.push(elementId);
        }
      });
    } else if (type === 'revoke') {
      // For revoke, we might want to handle differently depending on requirements
      // For now, we'll mark page access as false and clear elements
      pageEntry.access = false;
      pageEntry.elements = pageEntry.elements.filter(e => 
        !elements.some(revokedElement => revokedElement.toString() === e.toString())
      );
    }
  });

  return effectivePermissions;
};

/**
 * Check if user has access to a specific page
 * @param {string} userId - User ID
 * @param {string} pageId - Page ID to check access for
 * @returns {boolean} - True if user has access to the page
 */
const hasPageAccess = async (userId, pageId) => {
  try {
    const permissions = await getUserEffectivePermissions(userId);
    const pagePermission = permissions.permissions.pages.find(
      p => p.page_id.toString() === pageId.toString()
    );
    
    return pagePermission ? pagePermission.access : false;
 } catch (error) {
    throw new Error(`Failed to check page access: ${error.message}`);
  }
};

/**
 * Check if user has access to a specific element on a page
 * Optimized to avoid duplicate permission lookups
 * @param {string} userId - User ID
 * @param {string} pageId - Page ID
 * @param {string} elementId - Element ID to check access for
 * @returns {boolean} - True if user has access to the element
 */
const hasElementAccess = async (userId, pageId, elementId) => {
  try {
    // Get permissions once and reuse
    const permissions = await getUserEffectivePermissions(userId);
    const pagePermission = permissions.permissions.pages.find(
      p => p.page_id.toString() === pageId.toString()
    );

    // Check if page access is granted
    if (!pagePermission || !pagePermission.access) {
      return false;
    }

    // Check if element is in the allowed list (empty array means all elements)
    if (!pagePermission.elements || pagePermission.elements.length === 0) {
      return true;
    }

    return pagePermission.elements.some(
      e => e.toString() === elementId.toString()
    );
  } catch (error) {
    throw new Error(`Failed to check element access: ${error.message}`);
  }
};

/**
 * Get all available pages for a user based on their permissions
 * @param {string} userId - User ID
 * @returns {Array} - List of accessible pages
 */
const getUserAccessiblePages = async (userId) => {
  try {
    const permissions = await getUserEffectivePermissions(userId);
    return permissions.permissions.pages
      .filter(page => page.access)
      .map(page => ({
        page_id: page.page_id,
        access: page.access,
        elements: page.elements
      }));
  } catch (error) {
    throw new Error(`Failed to get accessible pages: ${error.message}`);
  }
};

/**
 * Validate permission override against registry
 * Optimized to use bulk queries for better performance
 * @param {string} pageId - Page ID
 * @param {Array} elementIds - Element IDs to validate
 * @returns {Object} - Validation result
 */
const validateOverrideAgainstRegistry = async (pageId, elementIds) => {
  try {
    // Check if page exists
    const page = await Page.findById(pageId).lean();
    if (!page) {
      return {
        isValid: false,
        errors: [`Page with ID ${pageId} does not exist`]
      };
    }

    // Check if all elements exist and belong to the page using bulk query
    const elementIdsArray = Array.isArray(elementIds) ? elementIds : [elementIds];
    
    // Use $in query to fetch all elements at once
    const elements = await Element.find({
      _id: { $in: elementIdsArray }
    }).lean();
    
    // Build a map for quick lookup
    const elementMap = new Map(elements.map(e => [e._id.toString(), e]));
    const errors = [];
    
    for (const elementId of elementIdsArray) {
      const element = elementMap.get(elementId.toString());
      if (!element) {
        errors.push(`Element with ID ${elementId} does not exist`);
      } else if (element.page_id.toString() !== pageId.toString()) {
        errors.push(`Element with ID ${elementId} does not belong to page ${pageId}`);
      }
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  } catch (error) {
    throw new Error(`Failed to validate override: ${error.message}`);
  }
};

/**
 * Invalidate user permissions cache
 * Call this when user permissions change
 * @param {string} userId - User ID
 * @returns {Promise<boolean>} Success status
 */
const invalidateUserPermissionsCache = async (userId) => {
  try {
    return await invalidateUserPermissions(userId);
  } catch (error) {
    console.error(`Failed to invalidate user permissions cache: ${error.message}`);
    return false;
  }
};

/**
 * Bulk grant permissions to multiple users
 * @param {Array} requests - Array of permission grant requests
 * @param {string} adminId - Admin user ID performing the action
 * @returns {Object} - Bulk operation result
 */
const bulkGrantPermissions = async (requests, adminId) => {
  const results = {
    success: [],
    failed: [],
    summary: {
      total: requests.length,
      successful: 0,
      failed: 0
    }
  };

  for (const request of requests) {
    const { user_id, page_id, element_ids, type } = request;
    
    try {
      // Validate page exists
      const page = await Page.findById(page_id);
      if (!page) {
        throw new Error(`Page ${page_id} not found`);
      }
      
      // Validate elements if provided
      if (element_ids && element_ids.length > 0) {
        const validation = await validateOverrideAgainstRegistry(page_id, element_ids);
        if (!validation.isValid) {
          throw new Error(`Element validation failed: ${validation.errors.join(', ')}`);
        }
      }
      
      // Find existing override or create new one
      let override = await PermissionOverride.findOne({
        user_id,
        page_id,
        type: 'grant'
      });
      
      if (!override) {
        override = new PermissionOverride({
          user_id,
          page_id,
          type: 'grant',
          elements: element_ids || [],
          granted_by: adminId
        });
      } else {
        // Merge elements
        const existingElements = override.elements.map(e => e.toString());
        const newElements = element_ids || [];
        const mergedElements = [...new Set([...existingElements, ...newElements])];
        override.elements = mergedElements;
        override.updated_by = adminId;
      }
      
      await override.save();
      
      // Invalidate user cache
      await invalidateUserPermissionsCache(user_id);
      
      // Increment user permission version
      await User.findByIdAndUpdate(user_id, { $inc: { perm_version: 1 } });
      
      results.success.push({
        user_id,
        page_id,
        status: 'granted'
      });
      results.summary.successful++;
    } catch (error) {
      results.failed.push({
        user_id,
        page_id,
        error: error.message
      });
      results.summary.failed++;
    }
  }
  
  return results;
};

/**
 * Bulk revoke permissions from multiple users
 * @param {Array} requests - Array of permission revoke requests
 * @param {string} adminId - Admin user ID performing the action
 * @returns {Object} - Bulk operation result
 */
const bulkRevokePermissions = async (requests, adminId) => {
  const results = {
    success: [],
    failed: [],
    summary: {
      total: requests.length,
      successful: 0,
      failed: 0
    }
  };

  for (const request of requests) {
    const { user_id, page_id, element_ids } = request;
    
    try {
      // Find existing override
      const override = await PermissionOverride.findOne({
        user_id,
        page_id
      });
      
      if (!override) {
        throw new Error('No override found for this user and page');
      }
      
      if (element_ids && element_ids.length > 0) {
        // Remove specific elements
        override.elements = override.elements.filter(
          e => !element_ids.includes(e.toString())
        );
        
        // If no elements left, remove the override
        if (override.elements.length === 0) {
          await PermissionOverride.deleteOne({ _id: override._id });
        } else {
          override.updated_by = adminId;
          await override.save();
        }
      } else {
        // Remove all overrides for this user and page
        await PermissionOverride.deleteMany({ user_id, page_id });
      }
      
      // Invalidate user cache
      await invalidateUserPermissionsCache(user_id);
      
      // Increment user permission version
      await User.findByIdAndUpdate(user_id, { $inc: { perm_version: 1 } });
      
      results.success.push({
        user_id,
        page_id,
        status: 'revoked'
      });
      results.summary.successful++;
    } catch (error) {
      results.failed.push({
        user_id,
        page_id,
        error: error.message
      });
      results.summary.failed++;
    }
  }
  
  return results;
};

/**
 * Bulk validate permission overrides
 * @param {Array} requests - Array of validation requests
 * @returns {Object} - Validation results
 */
const bulkValidateOverrides = async (requests) => {
  const results = {
    valid: [],
    invalid: [],
    summary: {
      total: requests.length,
      valid: 0,
      invalid: 0
    }
  };

  for (const request of requests) {
    const { page_id, element_ids } = request;
    
    try {
      const validation = await validateOverrideAgainstRegistry(page_id, element_ids);
      
      if (validation.isValid) {
        results.valid.push({
          page_id,
          element_ids,
          status: 'valid'
        });
        results.summary.valid++;
      } else {
        results.invalid.push({
          page_id,
          element_ids,
          errors: validation.errors
        });
        results.summary.invalid++;
      }
    } catch (error) {
      results.invalid.push({
        page_id,
        element_ids,
        errors: [error.message]
      });
      results.summary.invalid++;
    }
  }
  
  return results;
};

/**
 * Get permissions for multiple users in bulk
 * @param {Array} userIds - Array of user IDs
 * @returns {Object} - Map of user IDs to permissions
 */
const getBulkUserPermissions = async (userIds) => {
  const results = {};
  
  // Use Promise.all for parallel fetching with caching
  await Promise.all(
    userIds.map(async (userId) => {
      try {
        const permissions = await getUserEffectivePermissions(userId);
        results[userId] = {
          success: true,
          permissions
        };
      } catch (error) {
        results[userId] = {
          success: false,
          error: error.message
        };
      }
    })
  );
  
  return results;
};

module.exports = {
  getUserEffectivePermissions,
  hasPageAccess,
  hasElementAccess,
  getUserAccessiblePages,
  resolveEffectivePermissions,
  validateOverrideAgainstRegistry,
  invalidateUserPermissions,
  bulkGrantPermissions,
  bulkRevokePermissions,
  bulkValidateOverrides,
  getBulkUserPermissions
};