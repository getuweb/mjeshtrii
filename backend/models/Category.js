
const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  description: {
    type: String,
    required: true
  },
  icon: {
    type: String // URL or icon name
  },
  isActive: {
    type: Boolean,
    default: true
  },
  creditCost: {
    type: Number,
    default: 1 // Default credits required to accept a job in this category
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Category', categorySchema);
