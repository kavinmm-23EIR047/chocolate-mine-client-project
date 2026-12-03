const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { resolveDeliveryCoordinates } = require('../utils/geoUtils');

// @desc    Get user profile
// @route   GET /api/v1/users/profile
exports.getProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('-password');
  
  res.status(200).json({
    status: 'success',
    data: user
  });
});

// @desc    Update user profile
// @route   PUT /api/v1/users/profile
exports.updateProfile = asyncHandler(async (req, res, next) => {
  const { name, phone, email } = req.body;
  
  const user = await User.findById(req.user._id);
  if (!user) return next(new AppError('User not found', 404));

  // Update name
  if (name) user.name = name;
  
  // Update email if provided (email should be unique)
  if (email && email !== user.email) {
    const existingUser = await User.findOne({ email, _id: { $ne: user._id } });
    if (existingUser) {
      return next(new AppError('Email already in use by another account', 400));
    }
    user.email = email;
  }
  
  // Update phone
  if (phone !== undefined) {
    const formattedPhone = phone.trim() === '' ? null : phone.trim();
    if (formattedPhone !== user.phone) user.phoneVerified = false;
    user.phone = formattedPhone;
  }

  // Update address fields (updating default address)
  const { address, city, pincode } = req.body;
  if (address || city || pincode) {
    let defaultAddr = user.addresses.find(addr => addr.isDefault);
    if (!defaultAddr && user.addresses.length > 0) {
      defaultAddr = user.addresses[0];
      defaultAddr.isDefault = true;
    }

    if (defaultAddr) {
      if (address) defaultAddr.street = address;
      if (city) defaultAddr.city = city;
      if (pincode) defaultAddr.pincode = pincode;
    } else {
      // Create a default address if none exists
      user.addresses.push({
        fullName: name || user.name,
        phone: phone || user.phone,
        houseNo: 'N/A',
        street: address || 'Not provided',
        city: city || 'Coimbatore',
        pincode: pincode || '641001',
        isDefault: true
      });
    }
  }

  await user.save();


  const updatedUser = await User.findById(user._id).select('-password');
  
  res.status(200).json({
    status: 'success',
    data: updatedUser
  });

});

// @desc    Get user addresses
// @route   GET /api/v1/users/addresses
exports.getAddresses = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('addresses');
  res.status(200).json({ status: 'success', data: user.addresses });
});

// @desc    Add new address (with smart deduplication)
// @route   POST /api/v1/users/addresses
exports.addAddress = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user._id);

  let geo = {};
  try {
    geo = await resolveDeliveryCoordinates({
      lat: req.body.lat,
      lng: req.body.lng,
      pincode: req.body.pincode,
      isDelivery: true
    });
  } catch (err) {
    geo = {};
  }

  const targetLat = geo.lat ?? req.body.lat ?? null;
  const targetLng = geo.lng ?? req.body.lng ?? null;

  const normalized = (v) => String(v || '').trim().toLowerCase();

  // Find if user already has a matching address (by text or within 100 meters)
  const existingAddress = user.addresses.find(addr => {
    const isSameText = normalized(addr.street) === normalized(req.body.street) &&
                       normalized(addr.houseNo) === normalized(req.body.houseNo) &&
                       normalized(addr.pincode) === normalized(req.body.pincode);
    
    let isSameCoords = false;
    if (addr.lat && addr.lng && targetLat && targetLng) {
      const distKm = calculateDistanceKm(addr.lat, addr.lng, targetLat, targetLng);
      isSameCoords = distKm < 0.1; // within 100 meters
    }

    return isSameText || isSameCoords;
  });

  if (existingAddress) {
    // Update existing address instead of creating a duplicate
    Object.assign(existingAddress, {
      ...req.body,
      lat: targetLat,
      lng: targetLng
    });
    if (req.body.isDefault) {
      user.addresses.forEach(addr => addr.isDefault = false);
      existingAddress.isDefault = true;
    }
  } else {
    // Add new address
    const newAddress = {
      ...req.body,
      lat: targetLat,
      lng: targetLng,
      isDefault: user.addresses.length === 0 ? true : req.body.isDefault
    };

    if (newAddress.isDefault) {
      user.addresses.forEach(addr => addr.isDefault = false);
    }

    user.addresses.push(newAddress);
  }

  await user.save();

  res.status(200).json({ status: 'success', data: user.addresses });
});

// @desc    Update address
// @route   PATCH /api/v1/users/addresses/:addressId
exports.updateAddress = asyncHandler(async (req, res, next) => {
  const { addressId } = req.params;
  const user = await User.findById(req.user._id);

  const address = user.addresses.id(addressId);
  if (!address) return next(new AppError('Address not found', 404));

  let geo = {};
  try {
    geo = await resolveDeliveryCoordinates({
      lat: req.body.lat ?? address.lat,
      lng: req.body.lng ?? address.lng,
      pincode: req.body.pincode ?? address.pincode,
      isDelivery: true
    });
  } catch (err) {
    geo = {};
  }

  Object.assign(address, {
    ...req.body,
    lat: geo.lat ?? req.body.lat ?? address.lat ?? null,
    lng: geo.lng ?? req.body.lng ?? address.lng ?? null
  });

  if (req.body.isDefault) {
    user.addresses.forEach(addr => {
      if (addr._id.toString() !== addressId) addr.isDefault = false;
    });
  }

  await user.save();
  res.status(200).json({ status: 'success', data: user.addresses });
});

// @desc    Delete address
// @route   DELETE /api/v1/users/addresses/:addressId
exports.deleteAddress = asyncHandler(async (req, res, next) => {
  const { addressId } = req.params;
  const user = await User.findById(req.user._id);

  user.addresses = user.addresses.filter(addr => addr._id.toString() !== addressId);
  
  if (user.addresses.length > 0 && !user.addresses.some(addr => addr.isDefault)) {
    user.addresses[0].isDefault = true;
  }

  await user.save();
  res.status(200).json({ status: 'success', data: user.addresses });
});

// @desc    Toggle wishlist item
// @route   POST /api/v1/users/wishlist/toggle
exports.toggleWishlist = asyncHandler(async (req, res, next) => {
  const { productId, type } = req.body; // type = 'product' or 'customCake'
  const user = await User.findById(req.user._id);

  if (type === 'customCake') {
    const index = user.customCakeWishlist.indexOf(productId);
    if (index > -1) {
      user.customCakeWishlist.splice(index, 1);
    } else {
      user.customCakeWishlist.push(productId);
    }
  } else {
    const index = user.wishlist.indexOf(productId);
    if (index > -1) {
      user.wishlist.splice(index, 1);
    } else {
      user.wishlist.push(productId);
    }
  }

  await user.save();
  res.status(200).json({ status: 'success', data: { wishlist: user.wishlist, customCakes: user.customCakeWishlist } });
});

// @desc    Get user wishlist
// @route   GET /api/v1/users/wishlist
exports.getWishlist = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).populate('wishlist').populate('customCakeWishlist');
  res.status(200).json({ status: 'success', data: user.wishlist, customCakes: user.customCakeWishlist });
});

// @desc    Update FCM Token
// @route   PUT /api/v1/users/fcm-token
exports.updateFcmToken = asyncHandler(async (req, res, next) => {
  const { fcmToken, deviceName, remove } = req.body;

  const user = await User.findById(req.user._id);
  if (!user) {
    return next(new AppError('User not found', 404));
  }

  // Handle Token Removal/Disable
  if (remove || !fcmToken) {
    if (user.role === 'admin') {
      const AdminFcmToken = require('../models/AdminFcmToken');
      if (fcmToken) {
        await AdminFcmToken.deleteOne({ token: fcmToken });
      } else {
        await AdminFcmToken.deleteMany({ userId: user._id });
      }
    } else {
      if (fcmToken) {
        user.fcmTokens = (user.fcmTokens || []).filter(t => t.token !== fcmToken);
      } else {
        user.fcmTokens = [];
      }
      await user.save({ validateBeforeSave: false });
    }
    return res.status(200).json({
      status: 'success',
      message: 'FCM Token(s) removed successfully'
    });
  }

  // Disassociate this fcmToken from all other users and admins
  await User.updateMany(
    { _id: { $ne: user._id }, 'fcmTokens.token': fcmToken },
    { $pull: { fcmTokens: { token: fcmToken } } }
  );

  const AdminFcmToken = require('../models/AdminFcmToken');
  if (user.role === 'admin') {
    await AdminFcmToken.deleteMany({ token: fcmToken, userId: { $ne: user._id } });
  } else {
    await AdminFcmToken.deleteMany({ token: fcmToken });
  }

  if (user.role === 'admin') {
    // Store admin FCM tokens separately
    await AdminFcmToken.findOneAndUpdate(
      { token: fcmToken },
      { userId: user._id, deviceName: deviceName || 'Admin Device', createdAt: new Date() },
      { upsert: true, returnDocument: 'after' }
    );
  } else {
    // Store user FCM tokens (structured)
    if (!user.fcmTokens) {
      user.fcmTokens = [];
    }
    
    // Check if token already exists, update it; otherwise add new
    const existingIndex = user.fcmTokens.findIndex(t => t.token === fcmToken);
    if (existingIndex >= 0) {
      // Update existing token's timestamp and device name
      user.fcmTokens[existingIndex].deviceName = deviceName || user.fcmTokens[existingIndex].deviceName;
      user.fcmTokens[existingIndex].createdAt = new Date();
    } else {
      // Add new token, limit to 10 devices max
      if (user.fcmTokens.length >= 10) {
        user.fcmTokens.shift(); // Remove oldest
      }
      user.fcmTokens.push({
        token: fcmToken,
        deviceName: deviceName || 'Unknown Device',
        createdAt: new Date()
      });
    }
    await user.save({ validateBeforeSave: false });
  }

  res.status(200).json({
    status: 'success',
    message: 'FCM Token updated successfully'
  });
});
