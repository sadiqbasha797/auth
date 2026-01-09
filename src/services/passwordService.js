/**
 * Password Service
 * Handles password changes with proper session invalidation and security features
 */

const User = require('../models/User');
const Session = require('../models/Session');
const { hashPassword, comparePassword, validatePasswordStrength } = require('../utils/passwordUtils');
const { logger } = require('../utils/logger');

/**
 * Change user password and invalidate all sessions
 */
const changePassword = async (userId, currentPassword, newPassword) => {
  // Find user with password hash
  const user = await User.findById(userId).select('+password_hash');
  
  if (!user) {
    throw new Error('User not found');
  }
  
  // Verify current password
  const isCurrentValid = await comparePassword(currentPassword, user.password_hash);
  if (!isCurrentValid) {
    logger.warn(`Password change failed - invalid current password for user ${userId}`);
    throw new Error('Current password is incorrect');
  }
  
  // Validate new password strength
  const passwordValidation = validatePasswordStrength(newPassword);
  if (!passwordValidation.isValid) {
    throw new Error(`Password validation failed: ${passwordValidation.errors.join(', ')}`);
  }
  
  // Ensure new password is different from current
  const isSamePassword = await comparePassword(newPassword, user.password_hash);
  if (isSamePassword) {
    throw new Error('New password must be different from current password');
  }
  
  // Hash and update new password
  const newPasswordHash = await hashPassword(newPassword);
  user.password_hash = newPasswordHash;
  
  // Increment permission version to force logout from all sessions
  user.perm_version = (user.perm_version || 0) + 1;
  user.last_password_change = new Date();
  
  await user.save();
  
  // Invalidate all existing sessions
  await Session.updateMany(
    {
      user_id: userId,
      status: 'active'
    },
    {
      status: 'revoked',
      $set: {
        'metadata.revokedAt': new Date(),
        'metadata.revokedReason': 'password_changed'
      }
    }
  );
  
  logger.info(`Password changed and all sessions invalidated for user ${userId}`);
  
  return {
    success: true,
    message: 'Password changed successfully. All sessions have been logged out.',
    sessionsInvalidated: true
  };
};

/**
 * Force password reset (admin function)
 */
const forcePasswordReset = async (userId, adminId) => {
  const user = await User.findById(userId);
  
  if (!user) {
    throw new Error('User not found');
  }
  
  // Generate temporary password
  const tempPassword = generateTemporaryPassword();
  const tempPasswordHash = await hashPassword(tempPassword);
  
  // Update password and set requires_password_change flag
  user.password_hash = tempPasswordHash;
  user.perm_version = (user.perm_version || 0) + 1;
  user.requires_password_change = true;
  user.last_password_change = new Date();
  user.status = 'active'; // Ensure user is active
  
  await user.save();
  
  // Invalidate all sessions
  await Session.updateMany(
    {
      user_id: userId,
      status: 'active'
    },
    {
      status: 'revoked',
      $set: {
        'metadata.revokedAt': new Date(),
        'metadata.revokedReason': 'admin_force_reset'
      }
    }
  );
  
  logger.info(`Admin ${adminId} forced password reset for user ${userId}`);
  
  // Return temp password (in production, send via email/SMS)
  return {
    success: true,
    message: 'Password reset forced. User must change password on next login.',
    temporaryPassword: tempPassword, // In production, don't return this - send via secure channel
    sessionsInvalidated: true
  };
};

/**
 * Reset password via forgot password flow
 */
const resetPassword = async (token, newPassword) => {
  // Validate new password
  const passwordValidation = validatePasswordStrength(newPassword);
  if (!passwordValidation.isValid) {
    throw new Error(`Password validation failed: ${passwordValidation.errors.join(', ')}`);
  }
  
  // In production, validate the reset token here
  // This is a simplified version
  
  // For demo, assume token contains userId
  const userId = token.userId;
  
  const user = await User.findById(userId);
  
  if (!user) {
    throw new Error('User not found');
  }
  
  // Hash and update new password
  const newPasswordHash = await hashPassword(newPassword);
  user.password_hash = newPasswordHash;
  user.perm_version = (user.perm_version || 0) + 1;
  user.last_password_change = new Date();
  user.requires_password_change = false;
  
  await user.save();
  
  // Invalidate all sessions
  await Session.updateMany(
    {
      user_id: userId,
      status: 'active'
    },
    {
      status: 'revoked',
      $set: {
        'metadata.revokedAt': new Date(),
        'metadata.revokedReason': 'password_reset'
      }
    }
  );
  
  logger.info(`Password reset completed for user ${userId}`);
  
  return {
    success: true,
    message: 'Password reset successful. Please log in with your new password.',
    sessionsInvalidated: true
  };
};

/**
 * Generate temporary password
 */
const generateTemporaryPassword = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
  let password = '';
  
  // Ensure at least one of each required type
  password += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)];
  password += 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)];
  password += '0123456789'[Math.floor(Math.random() * 10)];
  password += '!@#$%^&*'[Math.floor(Math.random() * 8)];
  
  // Fill remaining length
  for (let i = 4; i < 16; i++) {
    password += chars[Math.floor(Math.random() * chars.length)];
  }
  
  // Shuffle the password
  return password.split('').sort(() => Math.random() - 0.5).join('');
};

/**
 * Validate password meets security requirements
 */
const validatePassword = (password) => {
  return validatePasswordStrength(password);
};

/**
 * Get password last changed date
 */
const getPasswordLastChanged = async (userId) => {
  const user = await User.findById(userId);
  
  if (!user) {
    throw new Error('User not found');
  }
  
  return {
    lastChanged: user.last_password_change,
    requiresChange: user.requires_password_change || false,
    daysSinceChange: user.last_password_change 
      ? Math.floor((Date.now() - new Date(user.last_password_change).getTime()) / (24 * 60 * 60 * 1000))
      : null
  };
};

module.exports = {
  changePassword,
  forcePasswordReset,
  resetPassword,
  validatePassword,
  getPasswordLastChanged,
  generateTemporaryPassword
};
