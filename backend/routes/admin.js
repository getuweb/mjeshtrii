
const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Job = require('../models/Job');
const Category = require('../models/Category');
const auth = require('../middleware/auth');
const Joi = require('joi');

// Authorization middleware
const authorize = (roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied' });
    }
    next();
  };
};

/**
 * @swagger
 * /api/admin/dashboard:
 *   get:
 *     summary: Get admin dashboard statistics
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dashboard stats retrieved successfully
 */
router.get('/dashboard', auth, authorize(['admin']), async (req, res) => {
  try {
    const [
      totalUsers,
      totalCustomers,
      totalLabourers,
      totalJobs,
      activeJobs,
      completedJobs,
      totalCategories
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'customer' }),
      User.countDocuments({ role: 'labourer' }),
      Job.countDocuments(),
      Job.countDocuments({ status: { $in: ['open', 'in_progress'] } }),
      Job.countDocuments({ status: 'completed' }),
      Category.countDocuments({ isActive: true })
    ]);
    
    res.json({
      users: {
        total: totalUsers,
        customers: totalCustomers,
        labourers: totalLabourers
      },
      jobs: {
        total: totalJobs,
        active: activeJobs,
        completed: completedJobs
      },
      categories: totalCategories
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

/**
 * @swagger
 * /api/admin/users:
 *   get:
 *     summary: Get all users for admin
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: role
 *         schema:
 *           type: string
 *           enum: [customer, labourer]
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *     responses:
 *       200:
 *         description: Users retrieved successfully
 */
router.get('/users', auth, authorize(['admin']), async (req, res) => {
  try {
    const { role, page = 1, limit = 10 } = req.query;
    const query = {};
    
    if (role) {
      query.role = role;
    }
    
    const skip = (page - 1) * limit;
    
    const users = await User.find(query)
      .select('-password')
      .populate('categories')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));
    
    const total = await User.countDocuments(query);
    
    res.json({
      users,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(total / limit),
        totalUsers: total,
        hasNext: page * limit < total,
        hasPrev: page > 1
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

/**
 * @swagger
 * /api/admin/users/{id}/credits:
 *   patch:
 *     summary: Recharge user credits
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - credits
 *             properties:
 *               credits:
 *                 type: number
 *                 minimum: 1
 *     responses:
 *       200:
 *         description: Credits recharged successfully
 */
router.patch('/users/:id/credits', auth, authorize(['admin']), async (req, res) => {
  try {
    const schema = Joi.object({
      credits: Joi.number().min(1).required()
    });
    
    const { error, value } = schema.validate(req.body);
    if (error) {
      return res.status(400).json({ message: error.details[0].message });
    }
    
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    if (user.role !== 'labourer') {
      return res.status(400).json({ message: 'Credits can only be recharged for labourers' });
    }
    
    user.credits += value.credits;
    await user.save();
    
    res.json({
      message: 'Credits recharged successfully',
      user: {
        id: user._id,
        name: user.name,
        credits: user.credits
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

/**
 * @swagger
 * /api/admin/users/{id}/status:
 *   patch:
 *     summary: Update user status
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - isActive
 *             properties:
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: User status updated successfully
 */
router.patch('/users/:id/status', auth, authorize(['admin']), async (req, res) => {
  try {
    const schema = Joi.object({
      isActive: Joi.boolean().required()
    });
    
    const { error, value } = schema.validate(req.body);
    if (error) {
      return res.status(400).json({ message: error.details[0].message });
    }
    
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { isActive: value.isActive },
      { new: true }
    ).select('-password');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    res.json({
      message: 'User status updated successfully',
      user
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;
