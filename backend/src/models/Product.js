const mongoose = require('mongoose');


// Weight schema for cake variants
const weightSchema = new mongoose.Schema({
  value: { type: String, required: true }
});

// Variant schema for price combinations
const variantSchema = new mongoose.Schema({
  flavor: { type: String, required: true },
  weight: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  stock: { type: Boolean, default: true }
});

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, unique: true, required: true, lowercase: true },
  sku: { type: String, unique: true, sparse: true, trim: true, uppercase: true },
  skuVariants: [{
    weight: { type: String, trim: true },
    flavor: { type: String, trim: true },
    sku: { type: String, required: true, trim: true, uppercase: true },
    unitPrice: { type: Number, min: 0 }
  }],

  // Accepts multiple categories
  category: {
    type: [String],
    default: []
  },

  subCategory: {
    type: String,
    trim: true,
    lowercase: true
  },

  location: {
    type: String,
    trim: true,
    lowercase: true,
    default: 'coimbatore'
  },

  occasion: {
    type: [String],
    default: []
  },

  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
  occasionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Occasion' }],

  // Regular product pricing (for non-cake items)
  price: { type: Number, min: 0 },
  offerPrice: { type: Number, min: 0 },

  // Cake-specific variant system
  cakeType: { type: String, trim: true, lowercase: true },
  weightPrices: [{ weight: { type: String }, price: { type: Number, min: 0 } }],
  hasVariants: { type: Boolean, default: false },
  hasWeights: { type: Boolean, default: false },
  weights: [weightSchema],
  variants: [variantSchema],
  flavors: [{
    name: { type: String, required: true },
    price: { type: Number, default: 0 },
    images: [String]
  }],
  allowCustomFlavor: { type: Boolean, default: false },
  allowCustomWeight: { type: Boolean, default: false },
  hasCustomWeights: { type: Boolean, default: false },
  customWeightPrices: [{ weight: { type: String }, price: { type: Number, min: 0 } }],

  description: { type: String, required: true },
  shortDescription: { type: String, required: true },
  image: { type: String, required: true },
  imagePublicId: { type: String },

  gallery: [String],
  stock: { type: Boolean, default: true },
  featured: { type: Boolean, default: false },
  bestseller: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  ratingsAverage: { type: Number, default: 0, min: 0, max: 5 },
  ratingsCount: { type: Number, default: 0 },

  coupon: {
    enabled: { type: Boolean, default: false },
    code: { type: String },
    type: { type: String, enum: ['flat', 'price', 'percent'] },
    value: { type: Number, min: 0 },
    startDate: { type: Date },
    endDate: { type: Date },
    usageLimit: { type: Number },
    usedCount: { type: Number, default: 0 }
  },

  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

function toSentenceCase(str) {
  if (!str || typeof str !== 'string') return str;
  const trimmed = str.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

productSchema.pre('save', function(next) {
  if (this.name && typeof this.name === 'string') {
    this.name = toSentenceCase(this.name);
  }
  if (typeof next === 'function') {
    next();
  }
});




// Removed Excel Synchronization Hooks for performance reasons.

module.exports = mongoose.model('Product', productSchema);
