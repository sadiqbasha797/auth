const Role = require('../models/Role');
const Page = require('../models/Page');
const Element = require('../models/Element');
const PermissionOverride = require('../models/PermissionOverride');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { validateOverrideAgainstRegistry, invalidateUserPermissions } = require('./permissionService');

/**
 * Invalidate user permissions cache after permission changes
 * @param {string} userId - User ID to invalidate cache for
 */
const clearUserPermissionCache = async (userId) => {
  try {
    await invalidateUserPermissions(userId);
  } catch (error) {
    console.error(`Failed to invalidate user permission cache: ${error.message}`);
  }
};

/**
 * Securely grant page access to a user with proper validation and audit logging
 * Optimized with parallel database calls and lean queries
 * @param {string} actorId - ID of the admin performing the action
 * @param {string} userId - ID of the user receiving the permission
 * @param {string} pageId - ID of the page to grant access to
 * @param {string} ip - IP address of the request
 * @param {string} userAgent - User agent of the request
 * @returns {Object} - Result of the operation
 */
const secureGrantPageAccess = async (actorId, userId, pageId, ip, userAgent) => {
  try {
    // Validate inputs
    if (!actorId || !userId || !pageId) {
      throw new Error('Missing required parameters');
    }

    // Fetch actor, target user, and page in parallel for better performance
    const [actor, targetUser, page] = await Promise.all([
      User.findById(actorId).lean(),
      User.findById(userId).lean(),
      Page.findById(pageId).lean()
    ]);

    // Validate actor permissions
    // Check if actor has admin role_id OR is a super-admin by role string
    const isSuperAdminByRole = actor.role === 'super-admin';
    const hasAdminRoleId = actor.role_id && process.env.ADMIN_ROLE_IDS?.split(',').includes(actor.role_id.toString());
    if (!actor || (!isSuperAdminByRole && !hasAdminRoleId)) {
      throw new Error('Actor does not have admin permissions');
    }

    // Validate target user
    if (!targetUser) {
      throw new Error('Target user does not exist');
    }

    // Validate page
    if (!page) {
      throw new Error('Page does not exist');
    }

    // Check if there's already a grant override for this user and page
    let override = await PermissionOverride.findOne({
      user_id: userId,
      page_id: pageId
    });

    if (override) {
      // Update existing override to grant access
      override.type = 'grant';
      if (!override.elements || !Array.isArray(override.elements)) {
        override.elements = [];
      }
    } else {
      // Create new override
      override = new PermissionOverride({
        user_id: userId,
        page_id: pageId,
        type: 'grant',
        elements: []
      });
    }

    await override.save();

    // Clear user permission cache
    await clearUserPermissionCache(userId);

    // Increment user's permission version to trigger session refresh
    await User.findByIdAndUpdate(userId, { $inc: { perm_version: 1 } });

    // Create audit log
    await AuditLog.create({
      actor_id: actorId,
      action: 'GRANT_PAGE',
      target_user_id: userId,
      page_id: pageId,
      ip,
      user_agent: userAgent
    });

    return {
      success: true,
      message: 'Page access granted successfully',
      overrideId: override._id
    };
  } catch (error) {
    // Log the error for debugging
    console.error('Error in secureGrantPageAccess:', error.message);
    throw error;
  }
};

/**
 * Securely revoke page access from a user with proper validation and audit logging
 * Optimized with parallel database calls and lean queries
 * @param {string} actorId - ID of the admin performing the action
 * @param {string} userId - ID of the user losing the permission
 * @param {string} pageId - ID of the page to revoke access from
 * @param {string} ip - IP address of the request
 * @param {string} userAgent - User agent of the request
 * @returns {Object} - Result of the operation
 */
const secureRevokePageAccess = async (actorId, userId, pageId, ip, userAgent) => {
  try {
    // Validate inputs
    if (!actorId || !userId || !pageId) {
      throw new Error('Missing required parameters');
    }

    // Fetch actor, target user, and page in parallel for better performance
    const [actor, targetUser, page] = await Promise.all([
      User.findById(actorId).lean(),
      User.findById(userId).lean(),
      Page.findById(pageId).lean()
    ]);

    // Validate actor permissions
    // Check if actor has admin role_id OR is a super-admin by role string
    const isSuperAdminByRole = actor.role === 'super-admin';
    const hasAdminRoleId = actor.role_id && process.env.ADMIN_ROLE_IDS?.split(',').includes(actor.role_id.toString());
    if (!actor || (!isSuperAdminByRole && !hasAdminRoleId)) {
      throw new Error('Actor does not have admin permissions');
    }

    // Validate target user
    if (!targetUser) {
      throw new Error('Target user does not exist');
    }

    // Validate page
    if (!page) {
      throw new Error('Page does not exist');
    }

    // Check if there's an existing override for this user and page
    let override = await PermissionOverride.findOne({
      user_id: userId,
      page_id: pageId
    });

    if (override) {
      // Update existing override to revoke access
      override.type = 'revoke';
    } else {
      // Create new override to revoke access
      override = new PermissionOverride({
        user_id: userId,
        page_id: pageId,
        type: 'revoke',
        elements: []
      });
    }

    await override.save();

    // Clear user permission cache
    await clearUserPermissionCache(userId);

    // Increment user's permission version to trigger session refresh
    await User.findByIdAndUpdate(userId, { $inc: { perm_version: 1 } });

    // Create audit log
    await AuditLog.create({
      actor_id: actorId,
      action: 'REVOKE_PAGE',
      target_user_id: userId,
      page_id: pageId,
      ip,
      user_agent: userAgent
    });

    return {
      success: true,
      message: 'Page access revoked successfully',
      overrideId: override._id
    };
  } catch (error) {
    // Log the error for debugging
    console.error('Error in secureRevokePageAccess:', error.message);
    throw error;
  }
};

/**
 * Securely grant element access to a user with proper validation and audit logging
 * Optimized with parallel database calls and lean queries
 * @param {string} actorId - ID of the admin performing the action
 * @param {string} userId - ID of the user receiving the permission
 * @param {string} pageId - ID of the page
 * @param {Array} elementIds - Array of element IDs to grant access to
 * @param {string} ip - IP address of the request
 * @param {string} userAgent - User agent of the request
 * @returns {Object} - Result of the operation
 */
const secureGrantElementAccess = async (actorId, userId, pageId, elementIds, ip, userAgent) => {
  try {
    // Validate inputs
    if (!actorId || !userId || !pageId || !elementIds || !Array.isArray(elementIds) || elementIds.length === 0) {
      throw new Error('Missing or invalid required parameters');
    }

    // Fetch actor and target user in parallel for better performance
    const [actor, targetUser] = await Promise.all([
      User.findById(actorId).lean(),
      User.findById(userId).lean()
    ]);

    // Validate actor permissions
    // Check if actor has admin role_id OR is a super-admin by role string
    const isSuperAdminByRole = actor.role === 'super-admin';
    const hasAdminRoleId = actor.role_id && process.env.ADMIN_ROLE_IDS?.split(',').includes(actor.role_id.toString());
    if (!actor || (!isSuperAdminByRole && !hasAdminRoleId)) {
      throw new Error('Actor does not have admin permissions');
    }

    // Validate target user
    if (!targetUser) {
      throw new Error('Target user does not exist');
    }

    // Validate the override against registry
    const validation = await validateOverrideAgainstRegistry(pageId, elementIds);
    if (!validation.isValid) {
      throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
    }

    // Find or create an override for this user and page
    let override = await PermissionOverride.findOne({
      user_id: userId,
      page_id: pageId
    });

    if (override) {
      // Add new elements to existing grant
      elementIds.forEach(elementId => {
        if (!override.elements.some(e => e.toString() === elementId)) {
          override.elements.push(elementId);
        }
      });
      // Ensure type is grant
      override.type = 'grant';
    } else {
      // Create new override
      override = new PermissionOverride({
        user_id: userId,
        page_id: pageId,
        type: 'grant',
        elements: elementIds
      });
    }

    await override.save();

    // Clear user permission cache
    await clearUserPermissionCache(userId);

    // Increment user's permission version to trigger session refresh
    await User.findByIdAndUpdate(userId, { $inc: { perm_version: 1 } });

    // Create audit log
    await AuditLog.create({
      actor_id: actorId,
      action: 'GRANT_ELEMENT',
      target_user_id: userId,
      page_id: pageId,
      element_id: elementIds[0], // Log the first element for this action
      ip,
      user_agent: userAgent
    });

    return {
      success: true,
      message: 'Element access granted successfully',
      overrideId: override._id
    };
  } catch (error) {
    // Log the error for debugging
    console.error('Error in secureGrantElementAccess:', error.message);
    throw error;
  }
};

/**
 * Securely revoke element access from a user with proper validation and audit logging
 * Optimized with parallel database calls and lean queries
 * @param {string} actorId - ID of the admin performing the action
 * @param {string} userId - ID of the user losing the permission
 * @param {string} pageId - ID of the page
 * @param {Array} elementIds - Array of element IDs to revoke access from
 * @param {string} ip - IP address of the request
 * @param {string} userAgent - User agent of the request
 * @returns {Object} - Result of the operation
 */
const secureRevokeElementAccess = async (actorId, userId, pageId, elementIds, ip, userAgent) => {
  try {
    // Validate inputs
    if (!actorId || !userId || !pageId || !elementIds || !Array.isArray(elementIds) || elementIds.length === 0) {
      throw new Error('Missing or invalid required parameters');
    }

    // Fetch actor and target user in parallel for better performance
    const [actor, targetUser] = await Promise.all([
      User.findById(actorId).lean(),
      User.findById(userId).lean()
    ]);

    // Validate actor permissions
    // Check if actor has admin role_id OR is a super-admin by role string
    const isSuperAdminByRole = actor.role === 'super-admin';
    const hasAdminRoleId = actor.role_id && process.env.ADMIN_ROLE_IDS?.split(',').includes(actor.role_id.toString());
    if (!actor || (!isSuperAdminByRole && !hasAdminRoleId)) {
      throw new Error('Actor does not have admin permissions');
    }

    // Validate target user
    if (!targetUser) {
      throw new Error('Target user does not exist');
    }

    // Validate the override against registry
    const validation = await validateOverrideAgainstRegistry(pageId, elementIds);
    if (!validation.isValid) {
      throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
    }

    // Find or create an override for this user and page
    let override = await PermissionOverride.findOne({
      user_id: userId,
      page_id: pageId
    });

    if (override) {
      // Remove elements from existing grant
      override.elements = override.elements.filter(e => 
        !elementIds.some(elementId => elementId === e.toString())
      );
      // Set type to revoke if no elements left
      if (override.elements.length === 0) {
        override.type = 'revoke';
      }
    } else {
      // Create new override to revoke elements
      override = new PermissionOverride({
        user_id: userId,
        page_id: pageId,
        type: 'revoke',
        elements: elementIds
      });
    }

    await override.save();

    // Clear user permission cache
    await clearUserPermissionCache(userId);

    // Increment user's permission version to trigger session refresh
    await User.findByIdAndUpdate(userId, { $inc: { perm_version: 1 } });

    // Create audit log
    await AuditLog.create({
      actor_id: actorId,
      action: 'REVOKE_ELEMENT',
      target_user_id: userId,
      page_id: pageId,
      element_id: elementIds[0], // Log the first element for this action
      ip,
      user_agent: userAgent
    });

    return {
      success: true,
      message: 'Element access revoked successfully',
      overrideId: override._id
    };
  } catch (error) {
    // Log the error for debugging
    console.error('Error in secureRevokeElementAccess:', error.message);
    throw error;
  }
};

/**
 * Create a new role with proper validation and audit logging
 * @param {string} actorId - ID of the admin performing the action
 * @param {Object} roleData - Role data to create
 * @param {string} ip - IP address of the request
 * @param {string} userAgent - User agent of the request
 * @returns {Object} - Result of the operation
 */
const createRoleSecurely = async (actorId, roleData, ip, userAgent) => {
  try {
    // Validate inputs
    if (!actorId || !roleData || !roleData.name || !roleData.description) {
      throw new Error('Missing required parameters');
    }

    // Verify that the actor has super admin permissions
    const actor = await User.findById(actorId).lean();
    // Check if actor has super admin role_id OR is a super-admin by role string
    const isSuperAdminByRole = actor.role === 'super-admin';
    const hasSuperAdminRoleId = actor.role_id && actor.role_id.toString() === process.env.SUPER_ADMIN_ROLE_ID;
    if (!actor || (!isSuperAdminByRole && !hasSuperAdminRoleId)) {
      throw new Error('Actor does not have super admin permissions');
    }

    // Check if role with this name already exists
    const existingRole = await Role.findOne({ name: roleData.name }).lean();
    if (existingRole) {
      throw new Error('Role with this name already exists');
    }

    const role = new Role({
      name: roleData.name,
      description: roleData.description,
      permissions: roleData.permissions || { pages: [] }
    });

    await role.save();

    // Create audit log
    await AuditLog.create({
      actor_id: actorId,
      action: 'CREATE_ROLE',
      ip,
      user_agent: userAgent
    });

    return {
      success: true,
      message: 'Role created successfully',
      role: role
    };
  } catch (error) {
    // Log the error for debugging
    console.error('Error in createRoleSecurely:', error.message);
    throw error;
  }
};

/**
 * Update a role with proper validation and audit logging
 * @param {string} actorId - ID of the admin performing the action
 * @param {string} roleId - ID of the role to update
 * @param {Object} updateData - Role data to update
 * @param {string} ip - IP address of the request
 * @param {string} userAgent - User agent of the request
 * @returns {Object} - Result of the operation
 */
const updateRoleSecurely = async (actorId, roleId, updateData, ip, userAgent) => {
  try {
    // Validate inputs
    if (!actorId || !roleId || !updateData) {
      throw new Error('Missing required parameters');
    }

    // Verify that the actor has super admin permissions
    const actor = await User.findById(actorId).lean();
    // Check if actor has super admin role_id OR is a super-admin by role string
    const isSuperAdminByRole = actor.role === 'super-admin';
    const hasSuperAdminRoleId = actor.role_id && actor.role_id.toString() === process.env.SUPER_ADMIN_ROLE_ID;
    if (!actor || (!isSuperAdminByRole && !hasSuperAdminRoleId)) {
      throw new Error('Actor does not have super admin permissions');
    }

    // Update the role
    const role = await Role.findByIdAndUpdate(
      roleId,
      updateData,
      { new: true, runValidators: true }
    );

    if (!role) {
      throw new Error('Role not found');
    }

    // Create audit log
    await AuditLog.create({
      actor_id: actorId,
      action: 'UPDATE_ROLE',
      ip,
      user_agent: userAgent
    });

    return {
      success: true,
      message: 'Role updated successfully',
      role: role
    };
  } catch (error) {
    // Log the error for debugging
    console.error('Error in updateRoleSecurely:', error.message);
    throw error;
  }
};

module.exports = {
  secureGrantPageAccess,
  secureRevokePageAccess,
  secureGrantElementAccess,
  secureRevokeElementAccess,
  createRoleSecurely,
  updateRoleSecurely
};
