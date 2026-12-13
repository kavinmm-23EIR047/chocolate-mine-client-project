const mongoose = require('mongoose');
const CustomCakeTheme = require('../models/CustomCakeTheme');
const CustomCakeColor = require('../models/CustomCakeColor');
const CustomCakeThemeColor = require('../models/CustomCakeThemeColor');
const CustomCakeFlavor = require('../models/CustomCakeFlavor');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const cloudinaryService = require('../services/cloudinaryService');

// --- FLAVOURS ---
exports.getFlavours = asyncHandler(async (req, res) => {
  const flavours = await CustomCakeFlavor.find().sort('category name');
  res.status(200).json({ status: 'success', data: flavours });
});

exports.getFlavourById = asyncHandler(async (req, res, next) => {
  const flavour = await CustomCakeFlavor.findById(req.params.id);
  if (!flavour) return next(new AppError('Flavour not found', 404));
  res.status(200).json({ status: 'success', data: flavour });
});

exports.createFlavour = asyncHandler(async (req, res, next) => {
  const flavour = await CustomCakeFlavor.create(req.body);
  res.status(201).json({ status: 'success', data: flavour });
});

exports.updateFlavour = asyncHandler(async (req, res, next) => {
  const flavour = await CustomCakeFlavor.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
  if (!flavour) return next(new AppError('Flavour not found', 404));
  res.status(200).json({ status: 'success', data: flavour });
});

exports.deleteFlavour = asyncHandler(async (req, res, next) => {
  const flavour = await CustomCakeFlavor.findByIdAndDelete(req.params.id);
  res.status(204).json({ status: 'success', data: null });
});

exports.getThemes = asyncHandler(async (req, res) => {
  const isSummary = req.query.summary === 'true' || req.query.fields === 'summary';
  const projection = isSummary ? { flavors: 0 } : {};
  const themes = await CustomCakeTheme.find({}, projection).sort('displayOrder name').lean();
  res.status(200).json({ status: 'success', data: themes });
});

exports.getThemeById = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id).lean();
  if (!theme) return next(new AppError('Theme not found', 404));
  res.status(200).json({ status: 'success', data: theme });
});

const toSentenceCase = (str) => {
  if (!str || typeof str !== 'string') return str;
  const trimmed = str.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
};

const sanitizeImageUrl = (url) => {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:')) return null;
  return trimmed;
};

const sanitizeThemeData = (data) => {
  const { _id, __v, createdAt, updatedAt, ...themeData } = data || {};
  if (typeof themeData.name === 'string') {
    themeData.name = toSentenceCase(themeData.name);
  }

  if (themeData.basePrice !== undefined) {
    themeData.basePrice = Math.max(0, parseFloat(themeData.basePrice) || 0);
  }
  if (themeData.displayOrder !== undefined) {
    themeData.displayOrder = parseInt(themeData.displayOrder) || 0;
  }

  if (themeData.hasWeights !== undefined) {
    themeData.hasWeights = Boolean(themeData.hasWeights);
  }
  if (Array.isArray(themeData.enabledStandardWeights)) {
    themeData.enabledStandardWeights = themeData.enabledStandardWeights
      .filter(w => typeof w === 'string' && w.trim() !== '')
      .map(w => w.trim());
  }
  if (themeData.hasCustomWeights !== undefined) {
    themeData.hasCustomWeights = Boolean(themeData.hasCustomWeights);
  }
  if (Array.isArray(themeData.customWeightPrices)) {
    themeData.customWeightPrices = themeData.customWeightPrices
      .filter(item => item && item.weight && item.weight.trim() !== '')
      .map(item => ({
        weight: String(item.weight).trim(),
        price: Math.max(0, parseFloat(item.price) || 0)
      }));
  }

  if (themeData.tiers) {
    ['tier1', 'tier2', 'tier3'].forEach(tier => {
      if (themeData.tiers[tier]) {
        themeData.tiers[tier] = {
          isActive: Boolean(themeData.tiers[tier].isActive),
          price: Math.max(0, parseFloat(themeData.tiers[tier].price) || 0)
        };
      } else {
        themeData.tiers[tier] = { isActive: tier === 'tier1', price: 0 };
      }
    });
  }

  if (Array.isArray(themeData.flavors)) {
    themeData.flavors = themeData.flavors
      .filter(f => f && typeof f === 'object')
      .map(f => ({
        name: f.name || 'Default Flavor',
        category: f.category || 'General',
        isActive: f.isActive !== false,
        weights: Array.isArray(f.weights) && f.weights.length > 0 
          ? f.weights.map(w => ({ kg: parseFloat(w.kg) || 1, price: Math.max(0, parseFloat(w.price) || 0) }))
          : [{ kg: 1, price: 0 }]
      }));
  }

  if (Array.isArray(themeData.colors)) {
    themeData.colors = themeData.colors
      .filter(c => c && typeof c === 'object')
      .map(c => {
        const { _id: colorId, ...rest } = c;
        const cleanColor = {
          ...rest,
          name: c.name || 'Custom Color',
          hexCode: c.hexCode || '',
          price: Math.max(0, parseFloat(c.price) || 0),
          isActive: c.isActive !== false,
          images: {
            tier1: sanitizeImageUrl(c.images?.tier1),
            tier2: sanitizeImageUrl(c.images?.tier2),
            tier3: sanitizeImageUrl(c.images?.tier3)
          }
        };
        if (colorId && mongoose.Types.ObjectId.isValid(colorId)) {
          cleanColor._id = colorId;
        }
        return cleanColor;
      });
  }

  return themeData;
};

exports.createTheme = asyncHandler(async (req, res, next) => {
  const themeData = sanitizeThemeData(req.body);
  if (!themeData.name) {
    return next(new AppError('Theme name is required', 400));
  }

  const existing = await CustomCakeTheme.findOne({ name: themeData.name }).select('_id name').lean();
  if (existing) {
    return next(new AppError(`A theme named "${themeData.name}" already exists. Please choose a different name or edit the existing theme.`, 400, 'DUPLICATE_KEY'));
  }
  
  if (themeData.flavors === undefined) {
    const activeFlavors = await CustomCakeFlavor.find({ isActive: true });
    themeData.flavors = activeFlavors.map(f => ({
      name: f.name,
      category: f.category || 'General',
      weights: f.weights,
      isActive: f.isActive
    }));
  }
  
  if (themeData.colors === undefined) {
    const activeColors = await CustomCakeColor.find({ isActive: true });
    themeData.colors = activeColors.map(c => ({
      name: c.name,
      hexCode: c.hexCode,
      isActive: c.isActive,
      price: 0,
      images: { tier1: null, tier2: null, tier3: null }
    }));
  }

  const theme = await CustomCakeTheme.create(themeData);
  res.status(201).json({ status: 'success', data: theme });
});

exports.updateTheme = asyncHandler(async (req, res, next) => {
  const sanitized = sanitizeThemeData(req.body);
  if (sanitized.name !== undefined) {
    if (!sanitized.name) {
      return next(new AppError('Theme name is required', 400));
    }
    const existing = await CustomCakeTheme.findOne({
      name: sanitized.name,
      _id: { $ne: req.params.id }
    }).select('_id').lean();
    if (existing) {
      return next(new AppError(`A theme named "${sanitized.name}" already exists. Please choose a different name.`, 400, 'DUPLICATE_KEY'));
    }
  }
  const theme = await CustomCakeTheme.findByIdAndUpdate(req.params.id, sanitized, { returnDocument: 'after', runValidators: true });
  if (!theme) return next(new AppError('Theme not found', 404));
  res.status(200).json({ status: 'success', data: theme });
});

exports.deleteTheme = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findByIdAndDelete(req.params.id);
  await CustomCakeThemeColor.deleteMany({ themeId: req.params.id });
  res.status(204).json({ status: 'success', data: null });
});

// --- THEME FLAVOURS ---
exports.addThemeFlavour = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const newFlavour = {
    name: req.body.name,
    category: req.body.category,
    isActive: req.body.isActive !== undefined ? req.body.isActive : true,
    weights: req.body.weights || []
  };

  theme.flavors.push(newFlavour);
  await theme.save();
  
  res.status(201).json({ status: 'success', data: theme.flavors[theme.flavors.length - 1] });
});

exports.updateThemeFlavour = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const flavour = theme.flavors.id(req.params.flavourId);
  if (!flavour) return next(new AppError('Flavour not found in this theme', 404));

  if (req.body.name) flavour.name = req.body.name;
  if (req.body.category) flavour.category = req.body.category;
  if (req.body.isActive !== undefined) flavour.isActive = req.body.isActive;
  if (req.body.weights) flavour.weights = req.body.weights;

  await theme.save();
  res.status(200).json({ status: 'success', data: flavour });
});

exports.deleteThemeFlavour = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const flavour = theme.flavors.id(req.params.flavourId);
  if (!flavour) return next(new AppError('Flavour not found in this theme', 404));

  flavour.deleteOne();
  await theme.save();
  res.status(204).json({ status: 'success', data: null });
});

// --- THEME COLORS (EMBEDDED) ---
exports.addThemeColor = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const newColor = {
    name: req.body.name,
    hexCode: req.body.hexCode || '',
    isActive: req.body.isActive !== undefined ? req.body.isActive : true,
    price: req.body.price || 0,
    images: req.body.images || { tier1: null, tier2: null, tier3: null }
  };

  theme.colors.push(newColor);
  await theme.save();

  const addedColor = theme.colors[theme.colors.length - 1];
  res.status(201).json({ status: 'success', data: addedColor });
});

exports.updateThemeColor = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const color = theme.colors.id(req.params.colorId);
  if (!color) return next(new AppError('Color not found in this theme', 404));

  if (req.body.name !== undefined) color.name = req.body.name;
  if (req.body.hexCode !== undefined) color.hexCode = req.body.hexCode;
  if (req.body.isActive !== undefined) color.isActive = req.body.isActive;
  if (req.body.price !== undefined) color.price = req.body.price;

  await theme.save();
  res.status(200).json({ status: 'success', data: color });
});

exports.deleteThemeColor = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const color = theme.colors.id(req.params.colorId);
  if (!color) return next(new AppError('Color not found in this theme', 404));

  color.deleteOne();
  await theme.save();
  res.status(204).json({ status: 'success', data: null });
});

const getCustomCakeFolderAndPublicId = (theme, colorName, tierKey) => {
  const categories = Array.isArray(theme?.category) 
    ? theme.category 
    : (typeof theme?.category === 'string' ? [theme.category] : []);

  const isWeddingOrAnniversary = categories.some(cat => {
    if (typeof cat !== 'string') return false;
    const clean = cat.toLowerCase().replace(/[\s_-]/g, '');
    return clean.includes('wedding') || clean.includes('anniversary');
  });

  const topFolder = isWeddingOrAnniversary ? 'wedding-and-anniversary' : 'custom-cakes';

  const themeSlug = (theme?.name || 'custom-cake')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const folderPath = `${topFolder}/${themeSlug || 'general'}`;

  const colorSlug = (colorName || 'default')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const tierSuffix = (tierKey && tierKey !== 'tier1') ? `-${tierKey}` : '';
  const publicId = `${colorSlug}${tierSuffix}`;

  return {
    folder: folderPath,
    public_id: publicId
  };
};

exports.updateThemeColorImages = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const color = theme.colors.id(req.params.colorId);
  if (!color) return next(new AppError('Color not found in this theme', 404));

  if (req.body.price !== undefined) {
    color.price = parseFloat(req.body.price) || 0;
  }

  const customCakeConfig = cloudinaryService.getCustomCakeCloudinaryConfig();

  const uploadFile = async (file, folderPath, publicId) => {
    const uploaded = await cloudinaryService.uploadBuffer(file.buffer, folderPath, file.mimetype, {
      public_id: publicId,
      unique_filename: false,
      overwrite: true,
      ...customCakeConfig
    });
    if (!uploaded) throw new Error('Image upload failed via buffer');
    return uploaded.secure_url;
  };

  const uploadBase64 = async (base64Str, folderPath, publicId) => {
    const uploaded = await cloudinaryService.uploadImage(base64Str, folderPath, {
      public_id: publicId,
      unique_filename: false,
      overwrite: true,
      ...customCakeConfig
    });
    if (!uploaded) throw new Error('Image upload failed');
    return uploaded.secure_url;
  };

  const tryUploadTier = async (tierKey, fileField) => {
    const { folder, public_id } = getCustomCakeFolderAndPublicId(theme, color.name, tierKey);

    const file = req.files?.[fileField]?.[0];
    if (file) {
      color.images[tierKey] = await uploadFile(file, folder, public_id);
      return;
    }

    const bodyValue = req.body[fileField];
    if (bodyValue === 'null' || bodyValue === 'delete' || bodyValue === 'remove' || bodyValue === 'clear') {
      color.images[tierKey] = null;
      return;
    }

    if (bodyValue && typeof bodyValue === 'string' && bodyValue.startsWith('data:image/')) {
      color.images[tierKey] = await uploadBase64(bodyValue, folder, public_id);
    }
  };

  try {
    await tryUploadTier('tier1', 'tier1Image');
    await tryUploadTier('tier2', 'tier2Image');
    await tryUploadTier('tier3', 'tier3Image');
  } catch (error) {
    return next(new AppError('Failed to upload images: ' + error.message, 500));
  }

  const updatedTheme = await CustomCakeTheme.findOneAndUpdate(
    { _id: req.params.id, 'colors._id': req.params.colorId },
    {
      $set: {
        'colors.$.price': color.price,
        'colors.$.images': color.images
      }
    },
    { returnDocument: 'after', runValidators: true }
  );

  const updatedColor = updatedTheme.colors.id(req.params.colorId);
  res.status(200).json({ status: 'success', data: updatedColor });
});

exports.deleteThemeColorTierImage = asyncHandler(async (req, res, next) => {
  const { id, colorId, tierKey } = req.params;
  const theme = await CustomCakeTheme.findById(id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const color = theme.colors.id(colorId);
  if (!color) return next(new AppError('Color not found in this theme', 404));

  if (!['tier1', 'tier2', 'tier3'].includes(tierKey)) {
    return next(new AppError('Invalid tier key', 400));
  }

  color.images[tierKey] = null;

  const updatedTheme = await CustomCakeTheme.findOneAndUpdate(
    { _id: id, 'colors._id': colorId },
    { $set: { [`colors.$.images.${tierKey}`]: null } },
    { returnDocument: 'after', runValidators: true }
  );

  const updatedColor = updatedTheme.colors.id(colorId);
  res.status(200).json({ status: 'success', data: updatedColor });
});

exports.applyThemeColorToAll = asyncHandler(async (req, res, next) => {
  const theme = await CustomCakeTheme.findById(req.params.id);
  if (!theme) return next(new AppError('Theme not found', 404));

  const sourceColor = theme.colors.id(req.params.colorId);
  if (!sourceColor) return next(new AppError('Source color not found in this theme', 404));

  // Copy images and price to all other active colors in the theme
  theme.colors.forEach(color => {
    if (color._id.toString() !== sourceColor._id.toString()) {
      color.images = {
        tier1: sourceColor.images.tier1,
        tier2: sourceColor.images.tier2,
        tier3: sourceColor.images.tier3
      };
      color.price = sourceColor.price;
    }
  });

  theme.markModified('colors');
  await theme.save();
  res.status(200).json({ status: 'success', data: theme.colors });
});

// --- MASTER COLORS ---
exports.getColors = asyncHandler(async (req, res) => {
  const colors = await CustomCakeColor.find().sort('name');
  res.status(200).json({ status: 'success', data: colors });
});

exports.createColor = asyncHandler(async (req, res, next) => {
  const color = await CustomCakeColor.create(req.body);
  res.status(201).json({ status: 'success', data: color });
});

exports.updateColor = asyncHandler(async (req, res, next) => {
  const color = await CustomCakeColor.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
  if (!color) return next(new AppError('Color not found', 404));
  res.status(200).json({ status: 'success', data: color });
});

exports.deleteColor = asyncHandler(async (req, res, next) => {
  const color = await CustomCakeColor.findByIdAndDelete(req.params.id);
  await CustomCakeThemeColor.deleteMany({ colorId: req.params.id });
  res.status(204).json({ status: 'success', data: null });
});

// --- THEME COLORS (IMAGES) ---
exports.getThemeColors = asyncHandler(async (req, res) => {
  const themeColors = await CustomCakeThemeColor.find()
    .populate('themeId', 'name')
    .populate('colorId', 'name hexCode');
  res.status(200).json({ status: 'success', data: themeColors });
});

exports.createThemeColor = asyncHandler(async (req, res, next) => {
  const { themeId, colorId, price } = req.body;
  if (!themeId || !colorId) return next(new AppError('Theme and Color are required', 400));
  
  const existing = await CustomCakeThemeColor.findOne({ themeId, colorId });
  if (existing) return next(new AppError('Image mapping for this Theme and Color already exists', 400));

  let uploadedImages = {
    tier1: null,
    tier2: null,
    tier3: null
  };

  const uploadFile = async (fileBuffer, mimetype) => {
    const b64 = Buffer.from(fileBuffer).toString('base64');
    const dataUri = `data:${mimetype};base64,${b64}`;
    const uploaded = await cloudinaryService.uploadImage(dataUri, 'custom-cakes');
    if (!uploaded) throw new Error('Image upload failed');
    return uploaded.secure_url;
  };

  const uploadBase64 = async (base64Str) => {
    const uploaded = await cloudinaryService.uploadImage(base64Str, 'custom-cakes');
    if (!uploaded) throw new Error('Image upload failed');
    return uploaded.secure_url;
  };

  const tryUploadTier = async (tierKey, fileField) => {
    const file = req.files?.[fileField]?.[0];
    if (file) {
      uploadedImages[tierKey] = await uploadFile(file.buffer, file.mimetype);
      return;
    }

    const bodyValue = req.body[fileField];
    if (bodyValue) {
      uploadedImages[tierKey] = await uploadBase64(bodyValue);
    }
  };

  try {
    await tryUploadTier('tier1', 'tier1Image');
    await tryUploadTier('tier2', 'tier2Image');
    await tryUploadTier('tier3', 'tier3Image');
  } catch (error) {
    return next(new AppError('Failed to upload images: ' + error.message, 500));
  }

  const parsedPrice = price ? parseFloat(price) : 0;
  const themeColor = await CustomCakeThemeColor.create({ 
    themeId, 
    colorId, 
    images: uploadedImages, 
    price: parsedPrice 
  });
  res.status(201).json({ status: 'success', data: themeColor });
});

exports.deleteThemeColor = asyncHandler(async (req, res, next) => {
  const themeColor = await CustomCakeThemeColor.findByIdAndDelete(req.params.id);
  if (!themeColor) return next(new AppError('Theme Color mapping not found', 404));
  res.status(204).json({ status: 'success', data: null });
});

/**
 * Helper function to execute MongoDB Atlas Search ($search) aggregation pipeline on CustomCakeTheme collection.
 * Collection: customcakethemes
 * Index: default
 * Search fields: name, description, category, flavors, colors
 * Supports: Full-text search, Partial matching, Typo tolerance, Ranked relevance score.
 * 
 * @param {String} q - Search query term
 * @returns {Promise<Array>} Custom cake theme documents matching Atlas Search criteria
 */
const executeThemeAtlasSearch = async (q) => {
  const searchTerm = (q || '').trim();
  if (!searchTerm) return [];

  try {
    const pipeline = [
      {
        $search: {
          index: 'default',
          compound: {
            should: [
              {
                text: {
                  query: searchTerm,
                  path: ['name', 'description', 'category', 'flavors.name', 'colors.name'],
                  fuzzy: {
                    maxEdits: 2,
                    prefixLength: 1,
                    maxExpansions: 50
                  }
                }
              },
              {
                phrase: {
                  query: searchTerm,
                  path: ['name', 'description', 'category', 'flavors.name', 'colors.name']
                }
              },
              {
                wildcard: {
                  query: `*${searchTerm}*`,
                  path: ['name', 'description', 'category', 'flavors.name', 'colors.name'],
                  allowAnalyzedField: true
                }
              }
            ]
          }
        }
      },
      {
        $addFields: {
          score: { $meta: 'searchScore' }
        }
      },
      {
        $sort: { score: -1 }
      }
    ];

    const results = await CustomCakeTheme.aggregate(pipeline);
    if (results && results.length > 0) {
      return results;
    }
  } catch (err) {
    console.warn('⚠️ Atlas Search unavailable for themes, falling back to regex:', err.message);
  }

  const buildFuzzyRegex = (term) => {
    const clean = (term || '').toLowerCase().trim();
    if (!clean) return new RegExp('.*', 'i');
    if (clean.length <= 2) return new RegExp(clean, 'i');
    const flexPattern = clean.split('').join('[a-z0-9]*');
    return new RegExp(`(${clean}|${flexPattern})`, 'i');
  };

  const regex = buildFuzzyRegex(searchTerm);
  const results = await CustomCakeTheme.find({
    $or: [
      { name: regex },
      { description: regex },
      { category: regex },
      { 'flavors.name': regex },
      { 'colors.name': regex }
    ]
  }).lean();
  return results;
};

exports.executeThemeAtlasSearch = executeThemeAtlasSearch;

/**
 * Controller endpoint to handle Custom Cake Themes search using MongoDB Atlas Search ($search).
 * Endpoint: GET /api/customcakethemes/search?q= or GET /api/v1/custom-cakes/themes/search?q=
 * Collection: customcakethemes
 * Index: default
 */
exports.searchThemesAtlas = asyncHandler(async (req, res) => {
  const q = req.query.q || req.query.query || req.query.search || '';
  const searchTerm = q.trim();

  if (!searchTerm || searchTerm.length < 2) {
    return res.status(200).json({ status: 'success', total: 0, data: [] });
  }

  try {
    const themes = await executeThemeAtlasSearch(searchTerm);
    res.status(200).json({ status: 'success', total: themes.length, data: themes });
  } catch (error) {
    console.error('Atlas Search Custom Cake Themes Error:', error);
    res.status(500).json({ status: 'error', message: 'Failed to search custom cake themes via Atlas Search' });
  }
});

exports.uploadCakePhoto = asyncHandler(async (req, res, next) => {
  if (!req.file) {
    return next(new AppError('Please provide an image file to upload.', 400));
  }
  const result = await cloudinaryService.uploadBuffer(req.file.buffer, 'custom-cake-photos', req.file.mimetype);
  if (!result || !result.secure_url) {
    return next(new AppError('Image upload failed. Please try again.', 500));
  }
  res.status(200).json({
    status: 'success',
    data: {
      url: result.secure_url,
      public_id: result.public_id
    }
  });
});


