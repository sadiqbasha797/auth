const mongoose = require('mongoose');

const roleSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    maxlength: 50
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  permissions: {
    pages: [{
      page_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Page',
        required: true
      },
      access: {
        type: Boolean,
        default: false
      },
      elements: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Element'
      }]
    }]
  }
}, {
  timestamps: true
});

// Indexes for performance - optimized for role lookups and permission queries
roleSchema.index({ name: 1 }, { unique: true });
// Index for permission lookups
roleSchema.index({ 'permissions.pages.page_id': 1 });
// Compound index for role and permission lookup
roleSchema.index({ _id: 1, 'permissions.pages.page_id': 1 });

module.exports = mongoose.model('Role', roleSchema);