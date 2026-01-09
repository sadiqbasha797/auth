const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  actor_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true
  },
  action: {
    type: String,
    required: true,
    index: true
  },
  target_user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true
  },
  target_resource_id: {
    type: mongoose.Schema.Types.ObjectId,
    index: true
  },
  target_resource_type: {
    type: String
  },
  ip: {
    type: String,
    required: true,
    index: true
  },
  user_agent: {
    type: String
  },
  request_method: {
    type: String
  },
  request_path: {
    type: String
  },
  success: {
    type: Boolean,
    default: true,
    index: true
  },
  status_code: {
    type: Number
  },
  severity: {
    type: String,
    enum: ['info', 'warning', 'critical', 'emergency'],
    default: 'info',
    index: true
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  details: {
    type: mongoose.Schema.Types.Mixed
  }
}, {
  timestamps: true
});

// Indexes for performance
auditLogSchema.index({ target_user_id: 1 });
auditLogSchema.index({ actor_id: 1 });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ actor_id: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ severity: 1, createdAt: -1 });
auditLogSchema.index({ success: 1, createdAt: -1 });
auditLogSchema.index({ ip: 1, createdAt: -1 });

// TTL index for automatic cleanup (90 days)
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

// Ensure virtual fields are serialized
auditLogSchema.set('toJSON', {
  virtuals: true,
  transform: function(doc, ret) {
    delete ret.__v;
    return ret;
  }
});

module.exports = mongoose.model('AuditLog', auditLogSchema);
