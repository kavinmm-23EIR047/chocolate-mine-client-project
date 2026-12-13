'use strict';

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Product = require('../src/models/Product');
const Addon = require('../src/models/Addon');
const {
  CUSTOM_CAKE_SKU,
  computeProductSkuEntries,
  computeAddonSku,
} = require('../src/services/skuService');

const escapeCsv = (value) => {
  const str = String(value ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

async function syncProductSkus() {
  try {
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    const usedSkus = new Set([CUSTOM_CAKE_SKU]);
    const csvRows = [];

    // 1. Active sellable products (sorted deterministically so repeated runs produce identical SKUs)
    const products = await Product.find({ isActive: { $ne: false } }).sort({ createdAt: 1, _id: 1 });
    console.log(`📦 Found ${products.length} active products`);

    // Clear existing product.sku first so unique sparse index never collides mid-update if re-ordered
    await Product.updateMany({}, { $unset: { sku: '' } });

    const productOps = [];
    for (const product of products) {
      const { baseSku, skuVariants, csvRows: prodCsvRows } = computeProductSkuEntries(product, usedSkus);
      productOps.push({
        updateOne: {
          filter: { _id: product._id },
          update: { $set: { sku: baseSku, skuVariants } },
        },
      });
      csvRows.push(...prodCsvRows);
    }

    if (productOps.length > 0) {
      await Product.bulkWrite(productOps);
    }
    console.log(`✅ Updated ${productOps.length} products with SKUs and skuVariants`);

    // 2. Active addons
    const addons = await Addon.find({ isActive: { $ne: false } }).sort({ createdAt: 1, _id: 1 });
    console.log(`🎀 Found ${addons.length} active addons`);

    await Addon.updateMany({}, { $unset: { sku: '' } });

    const addonOps = [];
    for (const addon of addons) {
      const { sku, csvRow } = computeAddonSku(addon, usedSkus);
      addonOps.push({
        updateOne: {
          filter: { _id: addon._id },
          update: { $set: { sku } },
        },
      });
      csvRows.push(csvRow);
    }

    if (addonOps.length > 0) {
      await Addon.bulkWrite(addonOps);
    }
    console.log(`✅ Updated ${addonOps.length} addons with SKUs`);

    // 3. Custom Cake ₹1 unit SKU for dynamic custom-built cakes
    csvRows.push({
      name: 'Custom Cake (1 Rupee Unit)',
      sku: CUSTOM_CAKE_SKU,
      unitPrice: 1,
      taxRate: 0,
      hsnCode: '1905',
      stockQuantity: 100000,
    });

    // 4. Write CSV file
    const exportsDir = path.join(__dirname, '../exports');
    if (!fs.existsSync(exportsDir)) {
      fs.mkdirSync(exportsDir, { recursive: true });
    }
    const csvPath = path.join(exportsDir, 'ollaibooks_products_skus.csv');
    const headers = ['name', 'sku', 'unitPrice', 'taxRate', 'hsnCode', 'stockQuantity'];
    const lines = [
      headers.join(','),
      ...csvRows.map((row) => headers.map((h) => escapeCsv(row[h])).join(',')),
    ];
    fs.writeFileSync(csvPath, lines.join('\n'), 'utf8');

    console.log(`📄 Exported ${csvRows.length} SKU rows to ${csvPath}`);
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('❌ SKU sync failed:', err);
    process.exit(1);
  }
}

syncProductSkus();
