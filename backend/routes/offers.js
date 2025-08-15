
const express = require('express');
const Joi = require('joi');
const Offer = require('../models/Offer');
const Job = require('../models/Job');
const User = require('../models/User');
const Category = require('../models/Category');
const { auth, authorize } = require('../middleware/auth');

const router = express.Router();

// Validation schemas
const createOfferSchema = Joi.object({
  job: Joi.string().required(),
  price: Joi.object({
    amount: Joi.number().min(0).required(),
    currency: Joi.string().default('USD')
  }).required(),
  message: Joi.string().min(10).max(500).required(),
  estimatedDuration: Joi.object({
    value: Joi.number().min(1).required(),
    unit: Joi.string().valid('hours', 'days', 'weeks').default('hours')
  }).optional()
});

/**
 * @swagger
 * /api/offers:
 *   post:
 *     summary: Create a new offer
 *     tags: [Offers]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - job
 *               - price
 *               - message
 *             properties:
 *               job:
 *                 type: string
 *               price:
 *                 type: object
 *                 properties:
 *                   amount:
 *                     type: number
 *                   currency:
 *                     type: string
 *               message:
 *                 type: string
 *     responses:
 *       201:
 *         description: Offer created successfully
 */
router.post('/', auth, authorize('labourer'), async (req, res) => {
  try {
    const { error, value } = createOfferSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ message: error.details[0].message });
    }
    
    // Check if job exists and is open
    const job = await Job.findById(value.job).populate(['category', 'customer']);
    if (!job) {
      return res.status(404).json({ message: 'Job not found' });
    }
    
    if (job.status !== 'open') {
      return res.status(400).json({ message: 'Job is no longer open for offers' });
    }
    
    // Check if labourer has credits and is in the job category
    const labourer = await User.findById(req.user.id);
    if (labourer.credits <= 0) {
      return res.status(400).json({ message: 'Insufficient credits to submit offer' });
    }
    
    if (!labourer.categories.includes(job.category._id)) {
      return res.status(403).json({ message: 'You are not qualified for this job category' });
    }
    
    // Check if offer already exists
    const existingOffer = await Offer.findOne({
      job: value.job,
      labourer: req.user.id
    });
    
    if (existingOffer) {
      return res.status(400).json({ message: 'You have already submitted an offer for this job' });
    }
    
    const offer = new Offer({
      ...value,
      labourer: req.user.id
    });
    
    await offer.save();
    await offer.populate(['job', 'labourer']);
    
    // Notify customer about new offer
    const io = req.app.get('io');
    io.to(job.customer._id.toString()).emit('new_offer', {
      offer: {
        id: offer._id,
        price: offer.price,
        message: offer.message,
        labourer: {
          id: offer.labourer._id,
          name: offer.labourer.name,
          rating: offer.labourer.rating
        },
        job: {
          id: job._id,
          title: job.title
        },
        createdAt: offer.createdAt
      }
    });
    
    res.status(201).json({
      message: 'Offer submitted successfully',
      offer
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

/**
 * @swagger
 * /api/offers/{id}/accept:
 *   patch:
 *     summary: Accept an offer
 *     tags: [Offers]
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
 *         description: Offer accepted successfully
 */
router.patch('/:id/accept', auth, authorize('customer'), async (req, res) => {
  try {
    const offer = await Offer.findById(req.params.id)
      .populate(['job', 'labourer']);
    
    if (!offer) {
      return res.status(404).json({ message: 'Offer not found' });
    }
    
    if (offer.job.customer.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to accept this offer' });
    }
    
    if (offer.status !== 'pending') {
      return res.status(400).json({ message: 'Offer is no longer available' });
    }
    
    if (offer.job.status !== 'open') {
      return res.status(400).json({ message: 'Job is no longer open' });
    }
    
    // Check if labourer still has credits
    const labourer = await User.findById(offer.labourer._id);
    const category = await Category.findById(offer.job.category);
    
    if (labourer.credits < category.creditCost) {
      return res.status(400).json({ message: 'Labourer has insufficient credits' });
    }
    
    // Accept the offer and update job
    offer.status = 'accepted';
    await offer.save();
    
    // Update job
    const job = await Job.findById(offer.job._id);
    job.status = 'in_progress';
    job.acceptedOffer = offer._id;
    job.assignedWorker = offer.labourer._id;
    await job.save();
    
    // Deduct credits from labourer
    labourer.credits -= category.creditCost;
    await labourer.save();
    
    // Reject all other offers for this job
    await Offer.updateMany(
      { 
        job: offer.job._id, 
        _id: { $ne: offer._id },
        status: 'pending'
      },
      { status: 'rejected' }
    );
    
    // Notify labourer about accepted offer
    const io = req.app.get('io');
    io.to(offer.labourer._id.toString()).emit('offer_accepted', {
      offerId: offer._id,
      jobId: job._id,
      creditsRemaining: labourer.credits
    });
    
    // Notify other labourers about rejected offers
    const rejectedOffers = await Offer.find({
      job: offer.job._id,
      _id: { $ne: offer._id },
      status: 'rejected'
    }).populate('labourer');
    
    rejectedOffers.forEach(rejectedOffer => {
      io.to(rejectedOffer.labourer._id.toString()).emit('offer_rejected', {
        offerId: rejectedOffer._id,
        jobId: job._id
      });
    });
    
    res.json({
      message: 'Offer accepted successfully',
      offer,
      job
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

/**
 * @swagger
 * /api/offers:
 *   get:
 *     summary: Get user's offers
 *     tags: [Offers]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Offers retrieved successfully
 */
router.get('/', auth, async (req, res) => {
  try {
    let query = {};
    
    if (req.user.role === 'labourer') {
      query.labourer = req.user.id;
    } else if (req.user.role === 'customer') {
      // Get offers for customer's jobs
      const userJobs = await Job.find({ customer: req.user.id }).select('_id');
      const jobIds = userJobs.map(job => job._id);
      query.job = { $in: jobIds };
    }
    
    const offers = await Offer.find(query)
      .populate(['job', 'labourer'])
      .sort({ createdAt: -1 });
    
    res.json({ offers });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;
