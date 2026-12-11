export const MIN_ORDER_FREE_DELIVERY = 199;
export const BELOW_THRESHOLD_DELIVERY_FEE = 10;
export const EMERGENCY_DELIVERY_FEE = 10;

export const MANAGEMENT_ROLES = new Set(['admin', 'manager', 'management']);
export const STAFF_ROLES = new Set(['staff', 'rider']);

export const isManagementRole = (role) => MANAGEMENT_ROLES.has(String(role || '').toLowerCase());
export const isStaffRole = (role) => STAFF_ROLES.has(String(role || '').toLowerCase());

export const PROMO_COUPONS = {
  FIRST50: {
    code: 'FIRST50',
    type: 'flat',
    value: 50,
    minOrder: 199,
    desc: '₹50 OFF on orders over ₹199'
  },
  NISSI10: {
    code: 'NISSI10',
    type: 'percent',
    value: 10,
    maxDiscount: 100,
    minOrder: 99,
    desc: '10% OFF on your order'
  },
  UGADI20: {
    code: 'UGADI20',
    type: 'flat',
    value: 30,
    minOrder: 149,
    desc: 'Festival ₹30 Special Discount'
  }
};

export const normalizePhoneDigits = (rawPhone) => {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.length > 10 ? digits.slice(-10) : digits;
};

export const validateAndComputeCoupon = (rawCode, subtotal) => {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return { valid: false, discount: 0, error: 'Please enter a coupon code.', coupon: null };
  }

  const coupon = PROMO_COUPONS[code];
  if (!coupon) {
    return { valid: false, discount: 0, error: `Coupon code "${code}" is invalid.`, coupon: null };
  }

  const safeSubtotal = Number(subtotal) || 0;
  if (safeSubtotal < coupon.minOrder) {
    return {
      valid: false,
      discount: 0,
      error: `Minimum order amount of ₹${coupon.minOrder} required for ${code}.`,
      coupon: null
    };
  }

  let discount = 0;
  if (coupon.type === 'flat') {
    discount = Math.min(coupon.value, safeSubtotal);
  } else if (coupon.type === 'percent') {
    discount = Math.min(Math.round((safeSubtotal * coupon.value) / 100), coupon.maxDiscount || 100);
  }

  return {
    valid: true,
    discount,
    error: '',
    coupon: { code: coupon.code, discount, desc: coupon.desc }
  };
};

export const calculateCartTotals = (
  cart = [],
  appliedCouponCode = null,
  deliveryRule = {},
  deliveryType = 'Normal'
) => {
  const freeMin = Number.isFinite(Number(deliveryRule?.freeDeliveryMin))
    ? Math.max(0, Number(deliveryRule.freeDeliveryMin))
    : MIN_ORDER_FREE_DELIVERY;
  const zoneFee = Number.isFinite(Number(deliveryRule?.deliveryFee))
    ? Math.max(0, Number(deliveryRule.deliveryFee))
    : BELOW_THRESHOLD_DELIVERY_FEE;

  const cartSubtotal = cart.reduce((sum, item) => {
    const price = Number(item?.price);
    const quantity = Number(item?.quantity);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity <= 0) {
      return sum;
    }
    return sum + price * Math.floor(quantity);
  }, 0);

  const cartItemCount = cart.reduce((sum, item) => {
    const quantity = Number(item?.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return sum;
    }
    return sum + Math.floor(quantity);
  }, 0);

  let activeCoupon = null;
  let couponDropReason = '';

  if (appliedCouponCode) {
    const check = validateAndComputeCoupon(appliedCouponCode, cartSubtotal);
    if (check.valid) {
      activeCoupon = check.coupon;
    } else if (cartSubtotal > 0) {
      couponDropReason = check.error;
    }
  }

  const discountAmount = activeCoupon ? activeCoupon.discount : 0;
  const discountedSubtotal = Math.max(0, cartSubtotal - discountAmount);
  const deliveryFee = cartSubtotal > 0 && cartSubtotal < freeMin ? zoneFee : 0;
  const emergencyFee = cartSubtotal > 0 && deliveryType === 'Emergency' ? EMERGENCY_DELIVERY_FEE : 0;
  const amountNeededForFreeDelivery = Math.max(0, freeMin - cartSubtotal);
  const grandTotal = discountedSubtotal + deliveryFee + emergencyFee;

  return {
    cartSubtotal,
    cartItemCount,
    activeCoupon,
    couponDropReason,
    discountAmount,
    discountedSubtotal,
    deliveryFee,
    emergencyFee,
    amountNeededForFreeDelivery,
    grandTotal
  };
};

export const mergeCartItem = (prevCart, product, qty = 1, selectedVariant = null) => {
  if (!product || !product.id || product.isUtility) {
    return { nextCart: prevCart, added: false, reason: 'invalid_product' };
  }

  const rawQty = Number(qty);
  const safeQty = Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty) : 1;

  const rawStock = selectedVariant?.stock ?? product.stock;
  const activeStock = Number(rawStock);
  if (!Number.isFinite(activeStock) || activeStock <= 0) {
    return { nextCart: prevCart, added: false, reason: 'out_of_stock' };
  }

  const activeUnit = selectedVariant?.unit || product.unit || '1 Unit';
  const rawPrice = selectedVariant?.price ?? product.price;
  const rawMrp = selectedVariant?.mrp ?? product.mrp ?? rawPrice;
  const activePrice = Number(rawPrice);
  const activeMrp = Number(rawMrp);

  if (!Number.isFinite(activePrice) || activePrice < 0 || !Number.isFinite(activeMrp) || activeMrp < 0) {
    return { nextCart: prevCart, added: false, reason: 'invalid_price' };
  }

  const cartItemId = selectedVariant
    ? `${product.id}-${String(activeUnit).replace(/\s+/g, '')}`
    : product.cartItemId || product.id;

  const flooredStock = Math.floor(activeStock);
  const existing = prevCart.find((item) => (item.cartItemId || item.id) === cartItemId);

  if (existing) {
    const existingQty = Number(existing.quantity);
    const safeExistingQty = Number.isFinite(existingQty) && existingQty > 0 ? Math.floor(existingQty) : 0;
    const newQty = Math.min(safeExistingQty + safeQty, flooredStock);

    const nextCart = prevCart.map((item) =>
      (item.cartItemId || item.id) === cartItemId
        ? {
            ...item,
            quantity: newQty,
            unit: activeUnit,
            price: activePrice,
            mrp: activeMrp,
            stock: flooredStock,
            selectedVariant: selectedVariant || item.selectedVariant || null
          }
        : item
    );
    return { nextCart, added: true };
  }

  const nextCart = [
    ...prevCart,
    {
      ...product,
      cartItemId,
      unit: activeUnit,
      price: activePrice,
      mrp: activeMrp,
      stock: flooredStock,
      selectedVariant: selectedVariant || null,
      quantity: Math.min(safeQty, flooredStock)
    }
  ];
  return { nextCart, added: true };
};

export const computeNextDeliveryLabel = (frequency = 'Daily', deliveryTime = '06:30 AM', now = new Date()) => {
  const next = new Date(now);
  next.setDate(next.getDate() + 1);

  if (frequency === 'Alternate Days') {
    next.setDate(next.getDate() + 1);
    return `${next.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}, ${deliveryTime}`;
  }

  if (frequency === 'Weekdays') {
    while (next.getDay() === 0 || next.getDay() === 6) {
      next.setDate(next.getDate() + 1);
    }
    return `${next.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}, ${deliveryTime}`;
  }

  if (frequency === 'Weekends') {
    while (next.getDay() !== 0 && next.getDay() !== 6) {
      next.setDate(next.getDate() + 1);
    }
    return `${next.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}, ${deliveryTime}`;
  }

  return `Tomorrow, ${deliveryTime}`;
};

const escapeCsvField = (val) => {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const buildOrdersCsv = (orders = []) => {
  const headers = [
    'Order ID',
    'Customer Name',
    'Phone',
    'Address',
    'Delivery Type',
    'Status',
    'Payment Method',
    'Payment Status',
    'UTR / Ref',
    'Subtotal',
    'Discount',
    'Coupon',
    'Delivery Fee',
    'Emergency Fee',
    'Total Amount',
    'Assigned Rider',
    'Items',
    'Placed At'
  ];

  const rows = orders.map((o) => [
    o.id,
    o.customerName,
    o.phone,
    o.address,
    o.deliveryType,
    o.status,
    o.paymentMethod,
    o.paymentStatus,
    o.utr || '',
    o.subtotal ?? 0,
    o.discountAmount ?? 0,
    o.appliedCoupon || '',
    o.deliveryFee ?? 0,
    o.emergencyFee ?? (o.isEmergency ? EMERGENCY_DELIVERY_FEE : 0),
    o.totalAmount ?? 0,
    o.assignedRider || '',
    (o.items || []).map((i) => `${i.quantity || 1}x ${i.name || i.productId || 'Item'}${i.unit ? ` (${i.unit})` : ''}`).join('; '),
    o.createdAt || o.placedAt || ''
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\r\n');
};

const UTILITY_SERVICE_LABELS = {
  electricity: 'Electricity Bill',
  dth: 'DTH Recharge',
  mobile: 'Mobile Recharge'
};

export const normalizeUtilityTransaction = (raw) => {
  if (!raw) return null;
  const serviceType = raw.service_type || raw.serviceType || 'electricity';
  return {
    id: raw.id,
    serviceType,
    categoryName: raw.categoryName || UTILITY_SERVICE_LABELS[serviceType] || serviceType,
    provider: raw.provider || '',
    accountNumber: raw.account_number || raw.accountNumber || '',
    amount: Number(raw.amount || 0),
    customerName: raw.customer_name || raw.customerName || 'Customer',
    customerPhone: raw.customer_phone || raw.customerPhone || '',
    status: raw.status || 'Submitted',
    referenceId: raw.reference_id || raw.referenceId || raw.id,
    createdAt: raw.created_at || raw.createdAt || new Date().toISOString()
  };
};

export const syncCartWithCatalog = (cart = [], products = []) => {
  if (!Array.isArray(cart) || cart.length === 0) return [];
  if (!Array.isArray(products) || products.length === 0) return cart;

  return cart
    .map((item) => {
      if (!item || !item.id) return null;
      const liveProduct = products.find((p) => p && !p.isUtility && p.id === item.id);
      if (!liveProduct) return null;

      const variants = Array.isArray(liveProduct.variants) ? liveProduct.variants : [];
      const targetUnit = item.selectedVariant?.unit || item.unit;
      const targetVariantId = item.selectedVariant?.variantId || item.selectedVariant?.id;

      const matchedVariant =
        (targetVariantId && variants.find((v) => v.variantId === targetVariantId || v.id === targetVariantId)) ||
        variants.find((v) => v.unit === targetUnit) ||
        (variants.length === 1 ? variants[0] : null);

      const rawStock = matchedVariant?.stock ?? liveProduct.stock ?? 0;
      const flooredStock = Number.isFinite(Number(rawStock)) ? Math.max(0, Math.floor(Number(rawStock))) : 0;
      if (flooredStock <= 0) return null;

      const rawPrice = matchedVariant?.price ?? liveProduct.price ?? item.price;
      const rawMrp = matchedVariant?.mrp ?? liveProduct.mrp ?? rawPrice;
      const livePrice = Number.isFinite(Number(rawPrice)) && Number(rawPrice) >= 0 ? Number(rawPrice) : Number(item.price || 0);
      const liveMrp = Number.isFinite(Number(rawMrp)) && Number(rawMrp) >= livePrice ? Number(rawMrp) : livePrice;
      const safeQty = Math.min(
        Math.max(1, Number.isFinite(Number(item.quantity)) ? Math.floor(Number(item.quantity)) : 1),
        flooredStock
      );

      return {
        ...item,
        name: liveProduct.name || item.name,
        nameTe: liveProduct.nameTe || item.nameTe,
        image2D: liveProduct.image2D || item.image2D || '',
        fallbackEmoji: liveProduct.fallbackEmoji || item.fallbackEmoji || '🧺',
        unit: matchedVariant?.unit || liveProduct.unit || item.unit,
        price: livePrice,
        mrp: liveMrp,
        stock: flooredStock,
        quantity: safeQty,
        selectedVariant: matchedVariant ? { ...matchedVariant } : item.selectedVariant || null
      };
    })
    .filter(Boolean);
};

const adjustOrderStockInProducts = (products = [], orderItems = [], direction = 1) => {
  if (!Array.isArray(orderItems) || orderItems.length === 0) return products;

  return products.map((prod) => {
    if (!prod || prod.isUtility) return prod;
    const matchingItems = orderItems.filter((it) => (it.productId || it.id) === prod.id);
    if (matchingItems.length === 0) return prod;

    let nextVariants = prod.variants;
    if (Array.isArray(prod.variants) && prod.variants.length > 0) {
      nextVariants = prod.variants.map((v) => {
        const matchedQty = matchingItems
          .filter((it) => it.unit === v.unit)
          .reduce((sum, it) => sum + Math.max(0, Number(it.quantity) || 0), 0);
        if (matchedQty <= 0) return v;
        return { ...v, stock: Math.max(0, Number(v.stock || 0) + direction * matchedQty) };
      });
    }

    const totalDelta = matchingItems.reduce((sum, it) => sum + Math.max(0, Number(it.quantity) || 0), 0);
    const primaryStock =
      Array.isArray(nextVariants) && nextVariants.length > 0
        ? nextVariants[0].stock
        : Math.max(0, Number(prod.stock || 0) + direction * totalDelta);

    return {
      ...prod,
      stock: primaryStock,
      variants: nextVariants
    };
  });
};

export const restoreOrderStockInProducts = (products = [], orderItems = []) =>
  adjustOrderStockInProducts(products, orderItems, 1);

export const deductOrderStockInProducts = (products = [], orderItems = []) =>
  adjustOrderStockInProducts(products, orderItems, -1);

const roundCurrency2 = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

const CATEGORY_DEFAULT_GST = {
  drinks: 18,
  snacks: 12,
  icecreams: 12,
  pickles: 5,
  pooja: 5
};

const FIVE_PCT_STAPLE_IDS = new Set(['prod-4', 'prod-6', 'prod-8', 'prod-9', 'prod-10']);

export const getProductTaxAndCostMeta = (itemOrProd, fallbackCatalogProd = null) => {
  const price = Math.max(0, Number(itemOrProd?.price ?? fallbackCatalogProd?.price ?? 0));
  const rawCost = Number(itemOrProd?.costPrice ?? fallbackCatalogProd?.costPrice);
  const costPrice =
    Number.isFinite(rawCost) && rawCost > 0 ? roundCurrency2(rawCost) : roundCurrency2(price * 0.84);

  const explicitGst = itemOrProd?.gstRate ?? fallbackCatalogProd?.gstRate;
  let gstRate = Number(explicitGst);
  if (!Number.isFinite(gstRate) || gstRate <= 0) {
    const prodId = itemOrProd?.productId || itemOrProd?.id || fallbackCatalogProd?.id;
    const category = itemOrProd?.category || fallbackCatalogProd?.category || '';
    if (FIVE_PCT_STAPLE_IDS.has(prodId)) {
      gstRate = 5;
    } else {
      gstRate = CATEGORY_DEFAULT_GST[category] ?? 0;
    }
  }

  const hsnCode = String(itemOrProd?.hsnCode || fallbackCatalogProd?.hsnCode || '').trim();
  return { costPrice, gstRate, hsnCode };
};

export const computeGstBreakdown = (items = [], catalogProducts = []) => {
  let grossTotal = 0;
  let totalTax = 0;

  items.forEach((it) => {
    const qty = Math.max(0, Number(it?.quantity) || 0);
    const price = Math.max(0, Number(it?.price) || 0);
    if (qty <= 0 || price <= 0) return;

    const prod = catalogProducts.find((p) => p && p.id === (it.productId || it.id));
    const { gstRate } = getProductTaxAndCostMeta(it, prod);
    const lineGross = price * qty;
    grossTotal += lineGross;

    if (gstRate > 0) {
      totalTax += (lineGross * gstRate) / (100 + gstRate);
    }
  });

  const roundedGross = roundCurrency2(grossTotal);
  const roundedTax = roundCurrency2(totalTax);
  const cgst = roundCurrency2(roundedTax / 2);
  const sgst = roundCurrency2(roundedTax - cgst);
  const taxableSubtotal = roundCurrency2(Math.max(0, roundedGross - roundedTax));

  return { taxableSubtotal, cgst, sgst, totalTax: roundedTax, grossTotal: roundedGross };
};

export const checkDeliveryZone = (pincode, deliveryZones = [], enforceZones = false) => {
  const cleanPin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  const activeZones = Array.isArray(deliveryZones) ? deliveryZones.filter((z) => z && z.isActive !== false) : [];
  const matchedZone = cleanPin.length === 6 ? activeZones.find((z) => z.pincode === cleanPin) : null;

  if (matchedZone) {
    return {
      matched: true,
      allowed: true,
      pincode: matchedZone.pincode,
      areaName: matchedZone.areaName || 'Service Area',
      deliveryFee: Number(matchedZone.deliveryFee ?? BELOW_THRESHOLD_DELIVERY_FEE),
      freeDeliveryMin: Number(matchedZone.freeDeliveryMin ?? MIN_ORDER_FREE_DELIVERY),
      emergencyEnabled: matchedZone.emergencyEnabled !== false,
      estimatedMins: Number(matchedZone.estimatedMins || 15),
      reason: ''
    };
  }

  if (enforceZones) {
    return {
      matched: false,
      allowed: false,
      pincode: cleanPin,
      areaName: 'Outside Approved PINs',
      deliveryFee: BELOW_THRESHOLD_DELIVERY_FEE,
      freeDeliveryMin: MIN_ORDER_FREE_DELIVERY,
      emergencyEnabled: false,
      estimatedMins: 30,
      reason: cleanPin.length === 6
        ? `PIN ${cleanPin} is currently outside our active delivery zones.`
        : 'Please enter a serviceable 6-digit PIN code.'
    };
  }

  return {
    matched: false,
    allowed: true,
    pincode: cleanPin,
    areaName: 'Standard Hyderabad Zone',
    deliveryFee: BELOW_THRESHOLD_DELIVERY_FEE,
    freeDeliveryMin: MIN_ORDER_FREE_DELIVERY,
    emergencyEnabled: true,
    estimatedMins: 15,
    reason: ''
  };
};

export const validateUtrNumber = (rawUtr) => {
  const clean = String(rawUtr || '').replace(/\s+/g, '').toUpperCase();
  if (!clean) return { valid: false, value: '', error: 'Please enter your UPI Reference / UTR number.' };
  if (!/^[A-Z0-9-]{6,30}$/.test(clean)) {
    return {
      valid: false,
      value: clean,
      error: 'Enter a valid 6–30 character alphanumeric UPI Ref / UTR number.'
    };
  }
  return { valid: true, value: clean, error: '' };
};

export const getFrequentOrderItems = (orders = [], products = [], limit = 6) => {
  const counts = new Map();
  orders.forEach((ord) => {
    if (!ord || ord.status === 'Cancelled' || !Array.isArray(ord.items)) return;
    ord.items.forEach((it) => {
      const prodId = it.productId || it.id;
      const prod = products.find((p) => p && !p.isUtility && p.id === prodId);
      if (!prod) return;

      const variants = Array.isArray(prod.variants) ? prod.variants : [];
      const matchedVariant =
        variants.find((v) => v.unit === it.unit) || variants[0] || { unit: prod.unit, price: prod.price, stock: prod.stock };
      const availableStock = Number(matchedVariant?.stock ?? prod.stock ?? 0);
      if (availableStock <= 0) return;

      const key = `${prod.id}::${matchedVariant.unit || prod.unit}`;
      const prev = counts.get(key) || {
        key,
        product: prod,
        variant: matchedVariant.unit ? matchedVariant : null,
        orderCount: 0
      };
      prev.orderCount += Math.max(1, Number(it.quantity) || 1);
      counts.set(key, prev);
    });
  });

  return Array.from(counts.values())
    .sort((a, b) => b.orderCount - a.orderCount)
    .slice(0, limit);
};

export const toLocalDateIso = (date = new Date()) => {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const isSubscriptionDueOnDate = (sub, targetDateIso) => {
  if (!sub || sub.status !== 'Active') return false;
  if (!targetDateIso) return false;

  const skipped = Array.isArray(sub.skippedDates) ? sub.skippedDates : [];
  if (skipped.includes(targetDateIso)) return false;
  if (sub.lastDispatchedDate && sub.lastDispatchedDate === targetDateIso) return false;

  const targetDate = new Date(`${targetDateIso}T06:30:00`);
  const day = targetDate.getDay();
  const freq = sub.frequency || 'Daily';

  if (freq === 'Weekdays') return day >= 1 && day <= 5;
  if (freq === 'Weekends') return day === 0 || day === 6;
  if (freq === 'Alternate Days' && sub.createdAt) {
    const startIso = toLocalDateIso(new Date(sub.createdAt));
    const startMs = new Date(`${startIso}T00:00:00`).getTime();
    const targetMs = new Date(`${targetDateIso}T00:00:00`).getTime();
    const diffDays = Math.round((targetMs - startMs) / (1000 * 60 * 60 * 24));
    return diffDays >= 0 && diffDays % 2 === 0;
  }

  return true;
};

export const buildDueMorningSubscriptions = (subscriptions = [], targetDateIso = toLocalDateIso()) => {
  const due = subscriptions.filter((s) => isSubscriptionDueOnDate(s, targetDateIso));
  const totalsByUnit = {};
  let totalValue = 0;

  due.forEach((s) => {
    const qty = Math.max(1, Number(s.quantity) || 1);
    const label = `${s.productName} (${s.unit})`;
    totalsByUnit[label] = (totalsByUnit[label] || 0) + qty;
    totalValue += qty * Math.max(0, Number(s.price) || 0);
  });

  return { targetDateIso, dueSubscriptions: due, totalsByUnit, totalValue };
};

export const computeRiderCollectionSummary = (orders = [], riders = []) => {
  const groups = new Map();

  orders.forEach((ord) => {
    if (!ord || ord.status !== 'Delivered' || ord.paymentStatus !== 'Paid' || ord.settlementBatchId) {
      return;
    }

    const riderKey = ord.assignedRiderId || ord.assignedRider || 'store-counter';
    const riderObj = riders.find((r) => r.id === ord.assignedRiderId);
    const riderName = riderObj?.name || ord.assignedRider || 'Store Self-Pickup / Direct';

    const entry = groups.get(riderKey) || {
      riderKey,
      riderId: ord.assignedRiderId || null,
      riderName,
      cashAmount: 0,
      upiAmount: 0,
      cardAmount: 0,
      totalAmount: 0,
      orderIds: []
    };

    const amount = Number(ord.totalAmount || 0);
    const method = String(ord.paymentMethod || '').toLowerCase();
    if (method.includes('cash') || method.includes('cod')) {
      entry.cashAmount += amount;
    } else {
      entry.upiAmount += amount;
    }

    entry.totalAmount += amount;
    entry.orderIds.push(ord.id);
    groups.set(riderKey, entry);
  });

  return Array.from(groups.values());
};

export const computeSalesAnalytics = (orders = [], products = []) => {
  const buckets = new Map();

  const sorted = [...orders].sort((a, b) => {
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tA - tB;
  });

  sorted.forEach((ord) => {
    const dt = ord.createdAt ? new Date(ord.createdAt) : null;
    const label =
      dt && !Number.isNaN(dt.getTime())
        ? dt.toLocaleTimeString([], { hour: 'numeric', hour12: true })
        : ord.placedAt || 'Today';

    const curr = buckets.get(label) || { time: label, orders: 0, revenue: 0, profit: 0, emergency: 0 };
    curr.orders += 1;
    if (ord.status !== 'Cancelled') {
      const ordRev = Number(ord.totalAmount || 0);
      curr.revenue += ordRev;

      const itemsCost = (ord.items || []).reduce((sum, it) => {
        const prod = products.find((p) => p && p.id === (it.productId || it.id));
        const { costPrice } = getProductTaxAndCostMeta(it, prod);
        return sum + costPrice * Math.max(1, Number(it.quantity) || 1);
      }, 0);
      const itemRev = (ord.items || []).reduce(
        (sum, it) => sum + Number(it.price || 0) * Math.max(1, Number(it.quantity) || 1),
        0
      );
      const discount = Number(ord.discountAmount || 0);
      const grossProfit = Math.max(0, roundCurrency2(itemRev - discount - itemsCost));
      curr.profit = roundCurrency2(curr.profit + grossProfit);
    }
    if (ord.isEmergency) {
      curr.emergency += 1;
    }
    buckets.set(label, curr);
  });

  return Array.from(buckets.values());
};
