const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema({
  user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  refresh_token_hash: {
    type: String,
    required: true,
    index: true
  },
  device: {
    type: String,
    required: true,
    trim: true
  },
  device_id: {
    type: String,
    required: false,
    trim: true,
    index: true
  },
  ip: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['active', 'revoked'],
    default: 'active',
    index: true
  },
  perm_version_at_creation: {
    type: Number,
    required: true
  },
  expires_at: {
    type: Date,
    required: true,
    index: { expireAfterSeconds: 0 } // TTL index for auto cleanup
  },
  last_used_at: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Indexes for performance
sessionSchema.index({ user_id: 1 });
sessionSchema.index({ refresh_token_hash: 1 });
sessionSchema.index({ status: 1 });
sessionSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ user_id: 1, device_id: 1, status: 1 });

module.exports = mongoose.model('Session', sessionSchema);