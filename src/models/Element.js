const mongoose = require('mongoose');

const elementSchema = new mongoose.Schema({
  page_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Page',
    required: true,
    index: true
  },
  key: {
    type: String,
    required: true,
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

// Indexes for performance - optimized for bulk operations and validation
elementSchema.index({ page_id: 1 });
elementSchema.index({ page_id: 1, key: 1 }, { unique: true });
// Index for bulk validation queries
elementSchema.index({ _id: 1, page_id: 1 });
// Index for createdAt sorting (useful for pagination)
elementSchema.index({ page_id: 1, createdAt: -1 });
// Index for key lookups within a page
elementSchema.index({ page_id: 1, key: 1, _id: 1 });

module.exports = mongoose.model('Element', elementSchema);