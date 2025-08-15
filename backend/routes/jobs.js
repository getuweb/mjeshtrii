
const express = require('express');
const Joi = require('joi');
const Job = require('../models/Job');
const User = require('../models/User');
const Category = require('../models/Category');
const Offer = require('../models/Offer');
const { auth, authorize } = require('../middleware/auth');

const router = express.Router();

// Validation schemas
const createJobSchema = Joi.object({
  title: Joi.string().min(5).max(100).required(),
  description: Joi.string().min(20).max(1000).required(),
  category: Joi.string().required(),
  location: Joi.object({
    address: Joi.string().required(),
    city: Joi.string().optional(),
    state: Joi.string().optional(),
    zipCode: Joi.string().optional(),
    coordinates: Joi.object({
      lat: Joi.number().optional(),
      lng: Joi.number().optional()
    }).optional()
  }).required(),
  budget: Joi.object({
    min: Joi.number().min(0).optional(),
    max: Joi.number().min(0).optional()
  }).optional(),
  deadline: Joi.date().min('now').optional(),
  urgency: Joi.string().valid('low', 'medium', 'high').default('medium'),
  requirements: Joi.array().items(Joi.string()).optional()
});

/**
 * @swagger
 * /api/jobs:
 *   post:
 *     summary: Create a new job
 *     tags: [Jobs]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *               - description
 *               - category
 *               - location
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               category:
 *                 type: string
 *               location:
 *                 type: object
 *     responses:
 *       201:
 *         description: Job created successfully
 */
router.post('/', auth, authorize('customer'), async (req, res) => {
  try {
    const { error, value } = createJobSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ message: error.details[0].message });
    }
    
    // Verify category exists
    const category = await Category.findById(value.category);
    if (!category || !category.isActive) {
      return res.status(400).json({ message: 'Invalid category' });
    }
    
    const job = new Job({
      ...value,
      customer: req.user.id
    });
    
    await job.save();
    await job.populate(['category', 'customer']);
    
    // Notify all labourers in this category
    const labourers = await User.find({
      role: 'labourer',
      categories: category._id,
      isActive: true,
      credits: { $gt: 0 }
    });
    
    const io = req.app.get('io');
    labourers.forEach(labourer => {
      io.to(labourer._id.toString()).emit('new_job', {
        job: {
          id: job._id,
          title: job.title,
          description: job.description,
          category: job.category.name,
          location: job.location,
          budget: job.budget,
          urgency: job.urgency,
          createdAt: job.createdAt
        }
      });
    });
    
    res.status(201).json({
      message: 'Job created successfully',
      job
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

/**
 * @swagger
 * /api/jobs:
 *   get:
 *     summary: Get jobs list
 *     tags: [Jobs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [open, in_progress, completed, cancelled]
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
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
 *         description: Jobs retrieved successfully
 */
router.get('/', auth, async (req, res) => {
  try {
    const { status, category, page = 1, limit = 10 } = req.query;
    const query = {};
    
    // Build query based on user role
    if (req.user.role === 'customer') {
      query.customer = req.user.id;
    } else if (req.user.role === 'labourer') {
      // Show jobs in labourer's categories
      const user = await User.findById(req.user.id);
      if (user.categories.length > 0) {
        query.category = { $in: user.categories };
      }
      // Only show open jobs for labourers
      query.status = 'open';
    }
    
    if (status) query.status = status;
    if (category) query.category = category;
    
    const skip = (page - 1) * limit;
    
    const jobs = await Job.find(query)
      .populate(['category', 'customer', 'assignedWorker', 'acceptedOffer'])
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));
    
    const total = await Job.countDocuments(query);
    
    res.json({
      jobs,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(total / limit),
        totalJobs: total,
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
 * /api/jobs/{id}:
 *   get:
 *     summary: Get job by ID
 *     tags: [Jobs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Job retrieved successfully
 *       404:
 *         description: Job not found
 */
router.get('/:id', auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.id)
      .populate(['category', 'customer', 'assignedWorker', 'acceptedOffer']);
    
    if (!job) {
      return res.status(404).json({ message: 'Job not found' });
    }
    
    // Get offers for this job if user is the customer
    let offers = [];
    if (req.user.role === 'customer' && job.customer._id.toString() === req.user.id) {
      offers = await Offer.find({ job: job._id })
        .populate('labourer')
        .sort({ createdAt: -1 });
    }
    
    res.json({ job, offers });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

/**
 * @swagger
 * /api/jobs/{id}/complete:
 *   patch:
 *     summary: Mark job as completed
 *     tags: [Jobs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               rating:
 *                 type: object
 *                 properties:
 *                   score:
 *                     type: number
 *                     minimum: 1
 *                     maximum: 5
 *                   review:
 *                     type: string
 *     responses:
 *       200:
 *         description: Job completed successfully
 */
router.patch('/:id/complete', auth, authorize('customer'), async (req, res) => {
  try {
    const job = await Job.findById(req.params.id).populate('assignedWorker');
    
    if (!job) {
      return res.status(404).json({ message: 'Job not found' });
    }
    
    if (job.customer.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized' });
    }
    
    if (job.status !== 'in_progress') {
      return res.status(400).json({ message: 'Job is not in progress' });
    }
    
    job.status = 'completed';
    job.completedAt = new Date();
    
    if (req.body.rating) {
      job.rating = {
        ...req.body.rating,
        ratedAt: new Date()
      };
      
      // Update worker's rating
      if (job.assignedWorker) {
        const worker = job.assignedWorker;
        const newCount = worker.rating.count + 1;
        const newAverage = ((worker.rating.average * worker.rating.count) + req.body.rating.score) / newCount;
        
        worker.rating.average = newAverage;
        worker.rating.count = newCount;
        await worker.save();
      }
    }
    
    await job.save();
    
    // Notify worker
    const io = req.app.get('io');
    if (job.assignedWorker) {
      io.to(job.assignedWorker._id.toString()).emit('job_completed', {
        jobId: job._id,
        rating: job.rating
      });
    }
    
    res.json({ message: 'Job completed successfully', job });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;
