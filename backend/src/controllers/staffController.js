const mongoose = require('mongoose');
const PDFDocument = require('pdfkit');
const Order = require('../models/Order');
const Product = require('../models/Product');
const InShopOrder = require('../models/InShopOrder');
const billdeskService = require('../services/billdeskService');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

// Store io instance (will be set from server.js)
let ioInstance = null;

// Function to set io instance from server
const setIo = (io) => {
  ioInstance = io;
  console.log('✅ Socket.io instance set in staffController');
};

// Helper to emit socket event for real-time updates
const emitOrderUpdate = (order) => {
  if (!ioInstance) {
    console.log('⚠️ Socket.io not initialized, skipping emit');
    return;
  }

  if (!order) return;

  // Emit to order room
  ioInstance.to(`order_${order._id}`).emit('order_detail_updated', {
    orderId: order._id,
    orderNumber: order.orderNumber,
    status: order.orderStatus,
    updatedAt: order.updatedAt,
    order: order.toObject()
  });

  // Emit to user room
  if (order.userId) {
    const userId = typeof order.userId === 'object' ? order.userId._id : order.userId;
    ioInstance.to(`user_${userId}`).emit('my_order_updated', {
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.orderStatus,
      updatedAt: order.updatedAt
    });
    ioInstance.to(`user_${userId}`).emit('orders_needs_refresh');
  }

  // Emit to admin room
  ioInstance.to('admin_room').emit('order_status_updated', {
    orderId: order._id,
    orderNumber: order.orderNumber,
    status: order.orderStatus,
    updatedAt: order.updatedAt,
    customerName: order.address?.fullName,
    customerPhone: order.address?.phone
  });
  ioInstance.to('admin_room').emit('dashboard_needs_refresh');

  // Emit to staff room if assigned
  if (order.assignedStaff) {
    ioInstance.to(`staff_${order.assignedStaff}`).emit('assigned_order_updated', {
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.orderStatus,
      updatedAt: order.updatedAt
    });
    ioInstance.to(`staff_${order.assignedStaff}`).emit('dashboard_needs_refresh');
  }

  // Broadcast general order status update
  ioInstance.emit('order_status_changed', {
    orderId: order._id,
    orderNumber: order.orderNumber,
    status: order.orderStatus,
    updatedAt: order.updatedAt
  });

  console.log(`📡 Socket: Order ${order.orderNumber} status = ${order.orderStatus}`);
};

// Helper to format order items for display with full product details
const formatOrderItems = (items) => {
  return items.map(item => ({
    id: item._id,
    name: item.name,
    qty: item.qty,
    price: item.price,
    originalPrice: item.originalPrice,
    totalPrice: item.price * item.qty,
    sku: item.sku,
    image: item.image,
    selectedFlavor: item.selectedFlavor || null,
    selectedWeight: item.selectedWeight || null,
    customFlavor: item.customFlavor || null,
    customWeight: item.customWeight || null,
    isCustomCake: item.isCustomCake || false,
    couponCode: item.couponCode || null,
    discountAmount: item.discountAmount || 0,
    customDetails: item.customDetails ? {
      flavour: item.customDetails.flavour,
      tiers: item.customDetails.tiers,
      weight: item.customDetails.weight,
      spongeType: item.customDetails.spongeType,
      creamColor: item.customDetails.creamColor,
      frostingColor: item.customDetails.frostingColor,
      designTheme: item.customDetails.designTheme,
      messageOnCake: item.customDetails.messageOnCake,
      candleRequired: item.customDetails.candleRequired,
      knifeIncluded: item.customDetails.knifeIncluded,
      eggless: item.customDetails.eggless,
      lessSugar: item.customDetails.lessSugar,
      notes: item.customDetails.notes,
      photoReferenceUrl: item.customDetails.photoReferenceUrl || item.customDetails.photoUrl || item.customDetails.photo || null,
      photoUrl: item.customDetails.photoUrl || item.customDetails.photoReferenceUrl || item.customDetails.photo || null
    } : null
  }));
};

// Status transition map: current status → allowed next statuses
const STATUS_TRANSITIONS = {
  confirmed: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],       // terminal state
  cancelled: []        // terminal state
};

// @desc    Staff Dashboard Stats
// @route   GET /api/v1/staff/dashboard
exports.getStaffDashboard = asyncHandler(async (req, res, next) => {
  const [outForDeliveryOrders, deliveredOrders, inShopOrdersCount, failedCount, paidCount] = await Promise.all([
    Order.countDocuments({ orderStatus: 'out_for_delivery' }),
    Order.countDocuments({ orderStatus: 'delivered' }),
    InShopOrder.countDocuments(),
    Order.countDocuments({ orderStatus: 'confirmed', paymentMethod: 'ONLINE', paymentStatus: { $ne: 'paid' } }),
    Order.countDocuments({ orderStatus: 'confirmed', $or: [{ paymentStatus: 'paid' }, { paymentMethod: 'COD' }] })
  ]);

  res.status(200).json({
    status: 'success',
    data: {
      confirmedOrders: paidCount,
      outForDeliveryOrders,
      deliveredOrders,
      inShopOrdersCount,
      failedOrdersCount: failedCount,
      paidNewOrdersCount: paidCount
    }
  });
});

// @desc    Get Confirmed Orders (Ready to be managed in kitchen)
// @route   GET /api/v1/staff/orders/new
exports.getNewOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ orderStatus: 'confirmed' })
    .populate('userId', 'name phone email')
    .sort('-createdAt');

  const formattedOrders = orders.map(order => ({
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0)
  }));

  res.status(200).json({
    status: 'success',
    count: orders.length,
    data: formattedOrders
  });
});

// @desc    Get Processing Orders
// @route   GET /api/v1/staff/orders/processing
exports.getProcessingOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ orderStatus: 'processing' })
    .populate('userId', 'name phone email')
    .sort('-createdAt');

  const formattedOrders = orders.map(order => ({
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0)
  }));

  res.status(200).json({
    status: 'success',
    count: orders.length,
    data: formattedOrders
  });
});

// @desc    Get Packed Orders
// @route   GET /api/v1/staff/orders/packed
exports.getPackedOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ orderStatus: 'packed' })
    .populate('userId', 'name phone email')
    .sort('-createdAt');

  const formattedOrders = orders.map(order => ({
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0)
  }));

  res.status(200).json({
    status: 'success',
    count: orders.length,
    data: formattedOrders
  });
});

// @desc    Get Out For Delivery Orders
// @route   GET /api/v1/staff/orders/out-for-delivery
exports.getOutForDeliveryOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({
    orderStatus: 'out_for_delivery'
  })
    .populate('userId', 'name phone email')
    .sort('-createdAt');

  const formattedOrders = orders.map(order => ({
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0)
  }));

  res.status(200).json({
    status: 'success',
    count: orders.length,
    data: formattedOrders
  });
});

// @desc    Get Delivered Orders
// @route   GET /api/v1/staff/orders/delivered
exports.getDeliveredOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({
    orderStatus: 'delivered'
  })
    .populate('userId', 'name phone email')
    .sort('-createdAt');

  const formattedOrders = orders.map(order => ({
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0)
  }));

  res.status(200).json({
    status: 'success',
    count: orders.length,
    data: formattedOrders
  });
});

// @desc    Get Single Order Details for Staff (Full Details)
// @route   GET /api/v1/staff/orders/:id
exports.getOrderDetails = asyncHandler(async (req, res, next) => {
  const order = await Order.findById(req.params.id)
    .populate('userId', 'name phone email')
    .populate('assignedStaff', 'name phone');

  if (!order) {
    return next(new AppError('Order not found', 404));
  }

  const orderDetails = {
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    skus: order.items.map(item => item.sku),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0),
    paymentBreakdown: {
      subtotal: order.subtotal,
      discount: order.discount,
      deliveryCharge: order.deliveryCharge,
      convenienceFee: order.convenienceFee,
      gst: order.gst,
      total: order.total
    }
  };

  res.status(200).json({
    status: 'success',
    data: orderDetails
  });
});

// @desc    Get KOT Data
// @route   GET /api/v1/staff/orders/:id/kot
exports.getKOTData = asyncHandler(async (req, res, next) => {
  let order = await Order.findById(req.params.id);
  if (!order) {
    order = await InShopOrder.findById(req.params.id);
  }

  if (!order) {
    return next(new AppError('Order not found', 404));
  }

  res.status(200).json({
    status: 'success',
    data: order
  });
});

// @desc    Print KOT
// @route   GET /api/v1/staff/orders/:id/kot/print
exports.printKOT = asyncHandler(async (req, res, next) => {
  let order = await Order.findById(req.params.id).populate('userId', 'name phone');
  if (!order) {
    order = await InShopOrder.findById(req.params.id);
  }

  if (!order) {
    return next(new AppError('Order not found', 404));
  }

  if (order.kotPrinted) {
    order.kotReprintCount = (order.kotReprintCount || 0) + 1;
  }
  order.kotPrinted = true;
  order.kotPrintedAt = new Date();
  await order.save();

  // Calculate estimated height dynamically to prevent excessive trailing empty space
  let estimatedHeight = 160; // base margins & header metadata
  order.items.forEach(item => {
    estimatedHeight += 36; // item name & qty row
    if (item.selectedFlavor || item.customFlavor) estimatedHeight += 14;
    if (item.selectedWeight || item.customWeight) estimatedHeight += 14;
    if (item.cakeMessage || item.messageOnCake) estimatedHeight += 14;

    if (item.isCustomCake && item.customDetails) {
      estimatedHeight += 24; // details divider
      if (item.customDetails.tiers) estimatedHeight += 14;
      if (item.customDetails.spongeType) estimatedHeight += 14;
      if (item.customDetails.creamColor) estimatedHeight += 14;
      if (item.customDetails.frostingColor) estimatedHeight += 14;
      if (item.customDetails.designTheme) estimatedHeight += 14;
      if (item.customDetails.eggless) estimatedHeight += 14;
      if (item.customDetails.lessSugar) estimatedHeight += 14;
      if (item.customDetails.photoReferenceUrl) estimatedHeight += 14;
      if (item.customDetails.notes) {
        const lineCount = Math.ceil(item.customDetails.notes.length / 28) || 1;
        estimatedHeight += lineCount * 14;
      }
    }

    if (item.designImages && (item.designImages.preview || item.designImages.front || item.designImages.top)) {
      estimatedHeight += 18;
      if (item.designImages.preview) estimatedHeight += 14;
      if (item.designImages.front) estimatedHeight += 14;
      if (item.designImages.top) estimatedHeight += 14;
    }
  });

  if (order.customCakePdfUrl) {
    estimatedHeight += 45;
  }

  if (order.cakeMessage || order.notes) {
    estimatedHeight += 30;
    if (order.cakeMessage) {
      const lineCount = Math.ceil(order.cakeMessage.length / 28) || 1;
      estimatedHeight += lineCount * 14;
    }
    if (order.notes) {
      const lineCount = Math.ceil(order.notes.length / 28) || 1;
      estimatedHeight += lineCount * 14;
    }
  }

  estimatedHeight += 60; // footer & padding
  estimatedHeight = Math.max(320, Math.ceil(estimatedHeight)); // minimum height guard

  const doc = new PDFDocument({ margin: 10, size: [226, estimatedHeight] });
  const buffers = [];
  doc.on('data', buffers.push.bind(buffers));
  doc.on('end', () => {
    const pdfBuffer = Buffer.concat(buffers);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="KOT-${order.kotNumber || order.orderNumber}.pdf"`);
    res.status(200).send(pdfBuffer);
  });

  // Helper function to draw crisp solid black divider line
  const drawDivider = () => {
    doc.moveDown(0.2);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000000').text('====================================');
    doc.moveDown(0.2);
  };

  // Write KOT content to PDF using 100% Pure Black Bold Helvetica for Thermal Printers
  doc.fillColor('#000000');
  doc.font('Helvetica-Bold').fontSize(13).text('THE CHOCOLATE MINE', { align: 'center' });
  doc.font('Helvetica-Bold').fontSize(9).text('KITCHEN ORDER TICKET (KOT)', { align: 'center' });

  drawDivider();

  doc.font('Helvetica-Bold').fontSize(9).fillColor('#000000');
  doc.text(`KOT No   : ${order.kotNumber || 'N/A'}`);
  doc.text(`Order No : ${order.orderNumber || 'N/A'}`);
  doc.text(`Reprint  : ${order.kotReprintCount || 0}`);
  doc.text(`Date     : ${new Date(order.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
  doc.text(`Delivery : ${order.deliveryDate ? new Date(order.deliveryDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'N/A'} (${order.deliverySlot || 'N/A'})`);
  const customerName = order.address?.fullName || order.customerName || order.userId?.name || 'N/A';
  const customerPhone = order.address?.phone || order.customerPhone || order.userId?.phone || 'N/A';
  doc.text(`Customer : ${customerName} (${customerPhone})`);

  drawDivider();

  doc.font('Helvetica-Bold').fontSize(9).fillColor('#000000').text('ITEMS PREPARATION:', { underline: true });
  doc.moveDown(0.3);

  order.items.forEach((item, index) => {
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#000000').text(`${item.name} x ${item.qty}`);

    if (item.selectedColor) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text(`  Color   : ${item.selectedColor}`);
    }
    if (item.selectedWeight || item.customWeight) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text(`  Weight  : ${item.selectedWeight || item.customWeight}`);
    }
    if (item.selectedFlavor || item.customFlavor) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text(`  Flavour : ${item.selectedFlavor || item.customFlavor}`);
    }
    if (item.cakeMessage || item.messageOnCake) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text(`  Msg on Cake : "${item.cakeMessage || item.messageOnCake}"`);
    }

    if (item.isCustomCake && item.customDetails) {
      doc.moveDown(0.1);
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text('  -- CUSTOM CAKE DETAILS --');
      if (item.customDetails.tiers) doc.text(`  Tiers          : ${item.customDetails.tiers}`);
      if (item.customDetails.spongeType) doc.text(`  Sponge         : ${item.customDetails.spongeType}`);
      if (item.customDetails.creamColor) doc.text(`  Cream Color    : ${item.customDetails.creamColor}`);
      if (item.customDetails.frostingColor) doc.text(`  Frosting Color : ${item.customDetails.frostingColor}`);
      if (item.customDetails.designTheme) doc.text(`  Theme          : ${item.customDetails.designTheme}`);
      if (item.customDetails.eggless) doc.text('  Eggless        : Yes 🌿');
      if (item.customDetails.lessSugar) doc.text('  Less Sugar     : Yes');
      if (item.customDetails.photoReferenceUrl) doc.text(`  Ref Photo      : ${item.customDetails.photoReferenceUrl}`);
      if (item.customDetails.notes) doc.text(`  Notes          : ${item.customDetails.notes}`);
    }

    if (item.designImages && (item.designImages.preview || item.designImages.front || item.designImages.top)) {
      doc.moveDown(0.1);
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text('  -- DESIGN IMAGES --');
      if (item.designImages.preview) doc.text(`  Preview : ${item.designImages.preview}`);
      if (item.designImages.front) doc.text(`  Front   : ${item.designImages.front}`);
      if (item.designImages.top) doc.text(`  Top     : ${item.designImages.top}`);
    }
    doc.moveDown(0.3);
  });

  if (order.customCakePdfUrl) {
    drawDivider();
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000000').text(`DESIGN PDF:`);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000000').text(order.customCakePdfUrl);
  }

  if (order.cakeMessage || order.notes) {
    drawDivider();
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000000').text('INSTRUCTIONS:');
    if (order.cakeMessage) doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text(`Msg on Cake : "${order.cakeMessage}"`);
    if (order.notes) doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text(`Notes       : ${order.notes}`);
  }

  drawDivider();
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#000000').text(`Generated: ${new Date(order.kotPrintedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`, { align: 'center' });
  doc.end();
});

// @desc    Mark KOT as Printed
// @route   PATCH /api/v1/staff/orders/:id/print-kot
exports.markKOTPrinted = asyncHandler(async (req, res, next) => {
  const order = await Order.findById(req.params.id);

  if (!order) {
    return next(new AppError('Order not found', 404));
  }

  order.kotPrinted = true;
  order.kotPrintedAt = new Date();
  await order.save();

  res.status(200).json({
    status: 'success',
    data: order
  });
});

// @desc    Update Order Status (smooth sequential transition, NO OTP)
// @route   PATCH /api/v1/staff/orders/:id/kitchen-status
// Flow: confirmed → out_for_delivery → delivered
exports.updateKitchenStatus = asyncHandler(async (req, res, next) => {
  const { status } = req.body;
  const order = await Order.findById(req.params.id).populate('userId', 'name phone email');

  if (!order) {
    return next(new AppError('Order not found', 404));
  }

  // Validate the status is a known status
  const allStatuses = ['confirmed', 'out_for_delivery', 'delivered', 'cancelled'];
  if (!allStatuses.includes(status)) {
    return next(new AppError('Invalid status', 400));
  }

  // Validate sequential transition
  const allowed = STATUS_TRANSITIONS[order.orderStatus];
  if (!allowed || !allowed.includes(status)) {
    return next(new AppError(
      `Cannot update from "${order.orderStatus}" to "${status}". Allowed: ${(allowed || []).join(', ') || 'none (terminal state)'}`,
      400
    ));
  }

  // If out_for_delivery, assign staff
  if (status === 'out_for_delivery') {
    order.assignedStaff = req.user._id;
  }

  // PROTECTION: 'delivered' status requires delivery OTP verification
  if (status === 'delivered') {
    const Order = require('../models/Order');
    const orderWithOtp = await Order.findById(order._id).select('+deliveryOtp');
    if (!orderWithOtp.deliveryOtpVerified) {
      return next(new AppError('Delivery OTP must be verified before marking order as delivered. Please use the Send OTP → Verify OTP flow.', 400));
    }
  }

  order.orderStatus = status;
  await order.save();

  // Emit socket update for real-time notifications
  emitOrderUpdate(order);

  // Trigger push/DB notifications for the user
  try {
    const notificationManager = require('../services/notificationManager');
    notificationManager.handleStatusChange(order, status).catch(console.error);
  } catch (err) {
    console.error('Failed to trigger handleStatusChange notification:', err);
  }
  billdeskService.syncOrderStatusToBillDesk(order).catch(err => console.error('BillDesk status sync error:', err.message));

  // Return formatted response with order details
  const responseData = {
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0)
  };

  res.status(200).json({
    status: 'success',
    data: responseData
  });
});

// @desc    Create In-Shop Order (walk-in customer, cash payment at counter)
// @route   POST /api/v1/staff/orders/in-shop
exports.createInShopOrder = asyncHandler(async (req, res, next) => {
  const { customerName, customerPhone, items, notes } = req.body;

  // Validate required fields
  if (!customerName || !customerName.trim()) {
    return next(new AppError('Customer name is required', 400));
  }
  if (!customerPhone || !customerPhone.trim()) {
    return next(new AppError('Customer phone is required', 400));
  }
  if (!items || !Array.isArray(items) || items.length === 0) {
    return next(new AppError('At least one item is required', 400));
  }

  // Build order items from the provided data
  const orderItems = [];
  let subtotal = 0;

  for (const item of items) {
    if (!item.productId || !item.name || !item.qty || item.price === undefined || item.price === null) {
      console.error('❌ Validation failed for item:', item);
      return next(new AppError(`Validation failed for item: ${item.name || 'Unknown'}. Missing required fields.`, 400));
    }

    let cleanProductId = String(item.productId).replace(/^custom_/, '');
    if (!mongoose.Types.ObjectId.isValid(cleanProductId)) {
      cleanProductId = new mongoose.Types.ObjectId().toString();
    }

    const itemTotal = Number(item.price) * Number(item.qty);
    subtotal += itemTotal;

    orderItems.push({
      productId: cleanProductId,
      name: item.name,
      qty: Number(item.qty),
      price: Number(item.price),
      originalPrice: Number(item.price),
      image: item.image || '',
      selectedFlavor: item.selectedFlavor || null,
      selectedWeight: item.selectedWeight || null,
      selectedColor: item.selectedColor || null,
      cakeMessage: item.cakeMessage || item.messageOnCake || null,
      isCustomCake: item.isCustomCake || false,
      category: item.category || 'General'
    });
  }
  const gst = 'Inclusive on product price';
  const convenienceFee = subtotal > 0 ? Math.round(subtotal * 0.025) : 0;
  const total = subtotal + convenienceFee;

  // Create the order
  const order = await InShopOrder.create({
    userId: req.user._id,
    createdByStaff: req.user._id,
    isInShopOrder: true,
    items: orderItems,
    subtotal,
    discount: 0,
    deliveryCharge: 0,
    convenienceFee,
    gst,
    total,
    paymentMethod: 'IN_SHOP',
    paymentStatus: 'paid',
    orderStatus: 'delivered',
    address: {
      fullName: customerName.trim(),
      phone: customerPhone.trim(),
      houseNo: 'In-Shop',
      street: 'The Chocolate Mine',
      city: 'Coimbatore',
      pincode: '641001'
    },
    notes: notes || '',
    deliveryDate: new Date(),
    deliverySlot: 'In-Shop Pickup'
  });

  // Emit socket update
  emitOrderUpdate(order);

  res.status(201).json({
    status: 'success',
    message: 'In-shop order created successfully',
    data: order
  });
});

// @desc    Get In-Shop Orders History
// @route   GET /api/v1/staff/orders/in-shop
exports.getInShopOrders = asyncHandler(async (req, res, next) => {
  const orders = await InShopOrder.find()
    .populate('userId', 'name email phone')
    .populate('createdByStaff', 'name phone')
    .sort('-createdAt');

  const formattedOrders = orders.map(order => ({
    ...order.toObject(),
    formattedItems: formatOrderItems(order.items),
    itemsCount: order.items.length,
    totalItems: order.items.reduce((sum, item) => sum + item.qty, 0)
  }));

  res.status(200).json({
    status: 'success',
    count: orders.length,
    data: formattedOrders
  });
});

// @desc    Update Kitchen / Order Status for Staff (NO OTP Required)
// @route   PATCH /api/v1/staff/orders/:id/kitchen-status
exports.updateKitchenStatus = asyncHandler(async (req, res, next) => {
  const { status } = req.body;
  const order = await Order.findById(req.params.id);

  if (!order) {
    return next(new AppError('Order not found', 404));
  }

  const allowedStatuses = ['awaiting_payment', 'confirmed', 'out_for_delivery', 'delivered', 'cancelled', 'failed'];
  if (!allowedStatuses.includes(status)) {
    return next(new AppError('Invalid status update', 400));
  }

  // If order is failed, do not allow any status updates
  if (order.orderStatus === 'failed' || order.paymentStatus === 'failed') {
    return next(new AppError('Cannot update status: this order has failed and is closed.', 400));
  }

  // If order is awaiting payment or online payment is pending/not paid, only allow moving to 'failed' or 'cancelled'
  if (order.orderStatus === 'awaiting_payment' || (order.paymentMethod === 'ONLINE' && order.paymentStatus !== 'paid')) {
    if (status !== 'failed' && status !== 'cancelled') {
      return next(new AppError('Cannot activate unpaid order. Only moving to "failed" is allowed for awaiting payment orders.', 400));
    }
  }

  if (status === 'delivered') {
    order.deliveryOtpVerified = true;
    order.deliveryOtpVerifiedAt = new Date();
  }

  if (status === 'out_for_delivery' && req.user && !order.assignedStaff) {
    order.assignedStaff = req.user._id;
  }

  order.orderStatus = status;
  await order.save();

  // Real-time socket emit
  emitOrderUpdate(order);

  // Trigger Notifications asynchronously
  const notificationManager = require('../services/notificationManager');
  notificationManager.handleStatusChange(order, status).catch(console.error);
  billdeskService.syncOrderStatusToBillDesk(order).catch(err => console.error('BillDesk status sync error:', err.message));

  res.status(200).json({
    status: 'success',
    data: order
  });
});

// Export setIo function for server.js
module.exports.setIo = setIo;
