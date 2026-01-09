const mongoose = require('mongoose');

const permissionOverrideSchema = new mongoose.Schema({
  user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  page_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Page',
    required: true
  },
  type: {
    type: String,
    enum: ['grant', 'revoke'],
    required: true
  },
  elements: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Element'
  }]
}, {
  timestamps: true
});

// Indexes for performance - optimized for bulk operations and queries
permissionOverrideSchema.index({ user_id: 1 });
permissionOverrideSchema.index({ user_id: 1, page_id: 1 });
permissionOverrideSchema.index({ user_id: 1, page_id: 1, type: 1 });
permissionOverrideSchema.index({ page_id: 1 });
// Compound index for efficient lookup during permission resolution
permissionOverrideSchema.index({ user_id: 1, type: 1 });

// TTL index for automatic cleanup of old overrides (optional - set expireAfterSeconds if needed)
// permissionOverrideSchema.index({ created_at: 1 }, { expireAfterSeconds: 31536000 }); // 1 year

module.exports = mongoose.model('PermissionOverride', permissionOverrideSchema);