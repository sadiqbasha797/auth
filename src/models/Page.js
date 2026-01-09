const mongoose = require('mongoose');

const pageSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    maxlength: 100
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  }
}, {
  timestamps: true
});

// Indexes for performance
pageSchema.index({ key: 1 }, { unique: true });
// Index for createdAt sorting (useful for pagination)
pageSchema.index({ createdAt: -1 });
// Compound index for key and description lookups
pageSchema.index({ key: 1, createdAt: -1 });

module.exports = mongoose.model('Page', pageSchema);