'use strict';

const CUSTOM_CAKE_SKU = 'CUSTOM-CAKE';

const BENTO_FLAVOR_PRICES = {
  'White Forest': 380,
  'Butterscotch': 390,
  'Rose Milk': 410,
  'Honey & Almond': 410,
  'Black Forest': 380,
  'Choco Fudge': 390,
  'Choco Truffle': 410,
  'Choco Oreo': 410,
  'Choco Caramel': 420,
  'Death by Chocolate': 450,
  'Red Velvet': 470,
  'Lotus Biscoff': 480,
  'Choco Pistachio': 480,
};

const STANDARD_CAKE_WEIGHTS = ['500g', '1kg', '1.5kg', '2kg', '2.5kg', '3kg'];

const CATEGORY_PREFIX_MAP = {
  'birthday cakes': 'CM-CAKE',
  'bento cakes': 'CM-BENTO',
  'brownie': 'CM-BRWN',
  'chocolates': 'CM-CHOC',
  'chocolate bouquet': 'CM-CBOQ',
  'flower bouquet': 'CM-FBOQ',
  'special cakes': 'CM-SPEC',
  'tres leches': 'CM-TRES',
  'mini cakes': 'CM-MINI',
  'christmas cakes': 'CM-XMAS',
  'cookies & desserts': 'CM-DESS',
  'cookies': 'CM-COOK',
};

const getWeightMultiplier = (weightStr) => {
  if (!weightStr) return 1;
  const w = String(weightStr).toLowerCase().replace(/\s+/g, '');
  if (w.includes('250g')) return 1;
  if (w.includes('500g')) return 1;
  if (w.includes('1.5kg')) return 3;
  if (w.includes('2.5kg')) return 5;
  if (w.includes('1kg')) return 2;
  if (w.includes('2kg')) return 4;
  if (w.includes('3kg')) return 6;
  return 1;
};

const getFlavorPrice = (flavor) => {
  if (!flavor) return 0;
  if (typeof flavor === 'object') {
    if (flavor.price && Number(flavor.price) > 0) return Number(flavor.price);
    if (flavor.name && BENTO_FLAVOR_PRICES[flavor.name]) return BENTO_FLAVOR_PRICES[flavor.name];
  }
  if (typeof flavor === 'string' && BENTO_FLAVOR_PRICES[flavor]) {
    return BENTO_FLAVOR_PRICES[flavor];
  }
  return 0;
};

const normalizeWeightKey = (weightStr) => {
  if (!weightStr) return '';
  const w = String(weightStr).toLowerCase().replace(/\s+/g, '');
  if (w === '250' || w === '250g' || w === '0.250g' || w === '0.25kg' || w === '.25kg') return '250g';
  if (w === '500' || w === '500g' || w === '0.5kg' || w === '.5kg') return '500g';
  if (w === '130' || w === '130g') return '130g';
  if (w === '200' || w === '200g') return '200g';
  if (w === '600' || w === '600g') return '600g';
  if (w === '70' || w === '70g') return '70g';
  if (w === '1000g' || w === '1kg' || w === '1.0kg') return '1kg';
  if (w === '1.5kg') return '1.5kg';
  if (w === '2kg' || w === '2.0kg') return '2kg';
  if (w === '2.5kg') return '2.5kg';
  if (w === '3kg' || w === '3.0kg') return '3kg';
  return w;
};

const normalizeFlavorKey = (flavorStr) => {
  if (!flavorStr) return '';
  return String(flavorStr).toLowerCase().trim().replace(/\s+/g, ' ');
};

const sanitizeSkuSegment = (value) => {
  return String(value || '')
    .toUpperCase()
    .replace(/&/g, 'AND')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
};

const getPrimaryCategory = (category) => {
  const list = Array.isArray(category)
    ? category
    : (typeof category === 'string' ? category.split(',') : []);
  const cleaned = list.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean);
  return cleaned[0] || '';
};

const getCategoryPrefix = (category) => {
  const primary = getPrimaryCategory(category);
  return CATEGORY_PREFIX_MAP[primary] || 'CM-PROD';
};

const getHsnCode = (category) => {
  const primary = getPrimaryCategory(category);
  if (primary === 'chocolates' || primary === 'chocolate bouquet') return '1806';
  if (primary === 'flower bouquet') return '0603';
  return '1905';
};

const reserveUniqueSku = (candidate, usedSkus) => {
  const base = sanitizeSkuSegment(candidate) || 'CM-ITEM';
  if (!usedSkus) return base;
  let sku = base;
  let counter = 2;
  while (usedSkus.has(sku)) {
    sku = `${base}-${counter}`;
    counter += 1;
  }
  usedSkus.add(sku);
  return sku;
};

const computeProductSkuEntries = (product, usedSkus = new Set()) => {
  const categoryStr = Array.isArray(product.category)
    ? product.category.join(' ').toLowerCase()
    : String(product.category || '').toLowerCase();
  const nameStr = String(product.name || '').toLowerCase();
  const isMiniCake = categoryStr.includes('mini') || nameStr.includes('mini');
  const isCake = categoryStr.includes('cake') || isMiniCake;
  const isBento = categoryStr.includes('bento') || String(product.cakeType || '').toLowerCase().includes('bento');

  const prefix = getCategoryPrefix(product.category);
  const slugSegment = sanitizeSkuSegment(product.slug || product.name || product._id);
  const baseSku = reserveUniqueSku(`${prefix}-${slugSegment}`, usedSkus);
  const hsnCode = getHsnCode(product.category);
  const stockQuantity = product.stock === false ? 0 : 100;

  const skuVariants = [];
  const csvRows = [];

  const customWeights = Array.isArray(product.customWeightPrices) ? product.customWeightPrices : [];

  // 1. Explicit flavor + weight variants
  if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0) {
    for (const v of product.variants) {
      const weightToken = sanitizeSkuSegment(normalizeWeightKey(v.weight) || v.weight);
      const flavorToken = sanitizeSkuSegment(v.flavor);
      const sku = reserveUniqueSku(`${baseSku}-${weightToken}-${flavorToken}`, usedSkus);
      const unitPrice = Math.round(Number(v.price || 0));
      skuVariants.push({ weight: v.weight, flavor: v.flavor, sku, unitPrice });
      csvRows.push({
        name: `${product.name} - ${v.flavor} (${v.weight})`,
        sku,
        unitPrice,
        taxRate: 0,
        hsnCode,
        stockQuantity: v.stock === false ? 0 : stockQuantity,
      });
    }
    return { baseSku, skuVariants, csvRows };
  }

  // 2. Bento cakes (design price + flavor price)
  if (isBento) {
    const rawWeight = customWeights[0]?.weight || product.weights?.[0]?.value || '250g';
    const canonicalWeight = normalizeWeightKey(rawWeight) || '250g';
    const weightToken = sanitizeSkuSegment(canonicalWeight);
    const designPrice = customWeights.length > 0 && customWeights[0]?.price !== undefined
      ? Number(customWeights[0].price)
      : Number(product.price || 0);

    const flavors = Array.isArray(product.flavors) && product.flavors.length > 0
      ? product.flavors
      : [];

    if (flavors.length > 0) {
      for (const fl of flavors) {
        const flavorName = fl.name || String(fl);
        const flavorToken = sanitizeSkuSegment(flavorName);
        const sku = reserveUniqueSku(`${baseSku}-${weightToken}-${flavorToken}`, usedSkus);
        const unitPrice = Math.round(designPrice + getFlavorPrice(fl));
        skuVariants.push({ weight: canonicalWeight, flavor: flavorName, sku, unitPrice });
        csvRows.push({
          name: `${product.name} - ${flavorName} (${canonicalWeight})`,
          sku,
          unitPrice,
          taxRate: 0,
          hsnCode,
          stockQuantity,
        });
      }
    } else {
      const sku = reserveUniqueSku(`${baseSku}-${weightToken}`, usedSkus);
      const unitPrice = Math.round(designPrice);
      skuVariants.push({ weight: canonicalWeight, flavor: null, sku, unitPrice });
      csvRows.push({
        name: `${product.name} (${canonicalWeight})`,
        sku,
        unitPrice,
        taxRate: 0,
        hsnCode,
        stockQuantity,
      });
    }
    return { baseSku, skuVariants, csvRows };
  }

  // 3. Products with customWeightPrices (Mini cakes, Tres Leches, Christmas cakes, Special tins, Brownie towers)
  if (customWeights.length > 0) {
    for (const cw of customWeights) {
      const canonicalWeight = normalizeWeightKey(cw.weight) || String(cw.weight || '').trim();
      const weightToken = sanitizeSkuSegment(canonicalWeight);
      const sku = reserveUniqueSku(`${baseSku}-${weightToken}`, usedSkus);
      const unitPrice = Math.round(Number(cw.price ?? product.price ?? 0));
      skuVariants.push({ weight: cw.weight, flavor: null, sku, unitPrice });
      csvRows.push({
        name: `${product.name} (${cw.weight})`,
        sku,
        unitPrice,
        taxRate: 0,
        hsnCode,
        stockQuantity,
      });
    }
    return { baseSku, skuVariants, csvRows };
  }

  // 4. Standard weight-based cakes (Birthday cakes, Tiramisu cake, etc.)
  if (isCake && product.hasWeights !== false) {
    const basePrice = Number(product.price || 0);
    for (const weight of STANDARD_CAKE_WEIGHTS) {
      const weightToken = sanitizeSkuSegment(weight);
      const sku = reserveUniqueSku(`${baseSku}-${weightToken}`, usedSkus);
      const unitPrice = Math.round(basePrice * getWeightMultiplier(weight));
      skuVariants.push({ weight, flavor: null, sku, unitPrice });
      csvRows.push({
        name: `${product.name} (${weight})`,
        sku,
        unitPrice,
        taxRate: 0,
        hsnCode,
        stockQuantity,
      });
    }
    return { baseSku, skuVariants, csvRows };
  }

  // 5. Single-price products (Brownies, Chocolates, Bouquets, Cookies, Pastries)
  const unitPrice = Math.round(
    product.offerPrice && product.offerPrice > 0 && product.offerPrice < product.price
      ? Number(product.offerPrice)
      : Number(product.price || 0)
  );
  csvRows.push({
    name: product.name,
    sku: baseSku,
    unitPrice,
    taxRate: 0,
    hsnCode,
    stockQuantity,
  });

  return { baseSku, skuVariants, csvRows };
};

const computeAddonSku = (addon, usedSkus = new Set()) => {
  const slugSegment = sanitizeSkuSegment(addon.name || addon._id);
  const sku = reserveUniqueSku(`CM-ADDON-${slugSegment}`, usedSkus);
  const nameLower = String(addon.name || '').toLowerCase();
  const hsnCode = nameLower.includes('candle') ? '3406' : '9505';
  return {
    sku,
    csvRow: {
      name: `${addon.name} (Add-on)`,
      sku,
      unitPrice: Math.round(Number(addon.price || 0)),
      taxRate: 0,
      hsnCode,
      stockQuantity: addon.isActive === false ? 0 : 100,
    },
  };
};

const resolveOrderItemSku = (product, { selectedWeight = null, selectedFlavor = null, isCustomCake = false } = {}) => {
  if (isCustomCake || !product) {
    return CUSTOM_CAKE_SKU;
  }

  const variants = Array.isArray(product.skuVariants) ? product.skuVariants : [];
  if (variants.length > 0) {
    const normWeight = normalizeWeightKey(selectedWeight);
    const normFlavor = normalizeFlavorKey(selectedFlavor);

    // 1. Exact weight + flavor match
    if (normWeight && normFlavor) {
      const exact = variants.find(
        (v) => normalizeWeightKey(v.weight) === normWeight && normalizeFlavorKey(v.flavor) === normFlavor
      );
      if (exact?.sku) return exact.sku;
    }

    // 2. Flavor match (e.g. Bento cakes)
    if (normFlavor) {
      const byFlavor = variants.find((v) => normalizeFlavorKey(v.flavor) === normFlavor);
      if (byFlavor?.sku) return byFlavor.sku;
    }

    // 3. Weight match (e.g. Birthday cakes, Tres leches, Mini cakes, Christmas cakes)
    if (normWeight) {
      const byWeight = variants.find((v) => normalizeWeightKey(v.weight) === normWeight);
      if (byWeight?.sku) return byWeight.sku;
    }

    // 4. First variant fallback if no weight/flavor provided
    if (!normWeight && !normFlavor && variants[0]?.sku) {
      return variants[0].sku;
    }
  }

  if (product.sku) {
    return product.sku;
  }

  return `${getCategoryPrefix(product.category)}-${sanitizeSkuSegment(product.slug || product.name || product._id)}`;
};

const loadUsedSkus = async (ProductModel, AddonModel = null, excludeProductId = null) => {
  const used = new Set([CUSTOM_CAKE_SKU]);
  const prodFilter = excludeProductId ? { _id: { $ne: excludeProductId } } : {};
  const prods = await ProductModel.find(prodFilter, 'sku skuVariants.sku').lean();
  for (const p of prods) {
    if (p.sku) used.add(p.sku);
    for (const v of p.skuVariants || []) {
      if (v.sku) used.add(v.sku);
    }
  }
  if (AddonModel) {
    const addons = await AddonModel.find({}, 'sku').lean();
    for (const a of addons) {
      if (a.sku) used.add(a.sku);
    }
  }
  return used;
};

module.exports = {
  CUSTOM_CAKE_SKU,
  BENTO_FLAVOR_PRICES,
  STANDARD_CAKE_WEIGHTS,
  normalizeWeightKey,
  normalizeFlavorKey,
  sanitizeSkuSegment,
  getCategoryPrefix,
  getHsnCode,
  computeProductSkuEntries,
  computeAddonSku,
  resolveOrderItemSku,
  loadUsedSkus,
};
