export const MIN_ORDER_FREE_DELIVERY = 199;
export const BELOW_THRESHOLD_DELIVERY_FEE = 10;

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

export const calculateCartTotals = (cart = [], appliedCouponCode = null) => {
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
  const deliveryFee =
    cartSubtotal > 0 && cartSubtotal < MIN_ORDER_FREE_DELIVERY ? BELOW_THRESHOLD_DELIVERY_FEE : 0;
  const amountNeededForFreeDelivery = Math.max(0, MIN_ORDER_FREE_DELIVERY - cartSubtotal);
  const grandTotal = discountedSubtotal + deliveryFee;

  return {
    cartSubtotal,
    cartItemCount,
    activeCoupon,
    couponDropReason,
    discountAmount,
    discountedSubtotal,
    deliveryFee,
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
    o.totalAmount ?? 0,
    o.assignedRider || '',
    (o.items || []).map((i) => `${i.quantity || 1}x ${i.name || i.productId || 'Item'}${i.unit ? ` (${i.unit})` : ''}`).join('; '),
    o.createdAt || o.placedAt || ''
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\r\n');
};

export const restoreOrderStockInProducts = (products = [], orderItems = []) => {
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
        return matchedQty > 0 ? { ...v, stock: Number(v.stock || 0) + matchedQty } : v;
      });
    }

    const totalRestored = matchingItems.reduce((sum, it) => sum + Math.max(0, Number(it.quantity) || 0), 0);
    const primaryStock =
      Array.isArray(nextVariants) && nextVariants.length > 0
        ? nextVariants[0].stock
        : Number(prod.stock || 0) + totalRestored;

    return {
      ...prod,
      stock: primaryStock,
      variants: nextVariants
    };
  });
};

export const computeSalesAnalytics = (orders = []) => {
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

    const curr = buckets.get(label) || { time: label, orders: 0, revenue: 0, emergency: 0 };
    curr.orders += 1;
    if (ord.status !== 'Cancelled') {
      curr.revenue += Number(ord.totalAmount || 0);
    }
    if (ord.isEmergency) {
      curr.emergency += 1;
    }
    buckets.set(label, curr);
  });

  return Array.from(buckets.values());
};
