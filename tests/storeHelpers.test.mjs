import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_ORDER_FREE_DELIVERY,
  BELOW_THRESHOLD_DELIVERY_FEE,
  EMERGENCY_DELIVERY_FEE,
  isManagementRole,
  isStaffRole,
  normalizePhoneDigits,
  validateAndComputeCoupon,
  calculateCartTotals,
  mergeCartItem,
  computeNextDeliveryLabel,
  buildOrdersCsv,
  computeSalesAnalytics,
  restoreOrderStockInProducts,
  deductOrderStockInProducts,
  normalizeUtilityTransaction,
  syncCartWithCatalog,
  checkDeliveryZone,
  computeGstBreakdown,
  validateUtrNumber,
  getFrequentOrderItems,
  buildDueMorningSubscriptions,
  computeRiderCollectionSummary
} from '../src/utils/storeHelpers.js';

test('role helpers match database RLS roles', () => {
  assert.equal(isManagementRole('admin'), true);
  assert.equal(isManagementRole('manager'), true);
  assert.equal(isManagementRole('management'), true);
  assert.equal(isManagementRole('staff'), false);
  assert.equal(isManagementRole('customer'), false);

  assert.equal(isStaffRole('staff'), true);
  assert.equal(isStaffRole('rider'), true);
  assert.equal(isStaffRole('admin'), false);
});

test('normalizePhoneDigits normalizes 10 and 12 digit Indian numbers', () => {
  assert.equal(normalizePhoneDigits('+91 98490 12345'), '9849012345');
  assert.equal(normalizePhoneDigits('919849012345'), '9849012345');
  assert.equal(normalizePhoneDigits('9849012345'), '9849012345');
});

test('coupon validation & reactive cart total calculations', () => {
  assert.equal(validateAndComputeCoupon('FIRST50', 150).valid, false);
  assert.equal(validateAndComputeCoupon('FIRST50', 250).discount, 50);
  assert.equal(validateAndComputeCoupon('NISSI10', 1200).discount, 100);
  assert.equal(validateAndComputeCoupon('UGADI20', 149).discount, 30);

  const smallCart = [{ id: 'prod-3', price: 32, quantity: 3 }]; // 96
  const smallTotals = calculateCartTotals(smallCart, 'NISSI10');
  assert.equal(smallTotals.cartSubtotal, 96);
  assert.equal(smallTotals.activeCoupon, null);
  assert.equal(smallTotals.deliveryFee, BELOW_THRESHOLD_DELIVERY_FEE);
  assert.equal(smallTotals.grandTotal, 96 + BELOW_THRESHOLD_DELIVERY_FEE);

  const bigCart = [{ id: 'prod-1', price: 340, quantity: 1 }]; // 340
  const bigTotals = calculateCartTotals(bigCart, 'FIRST50');
  assert.equal(bigTotals.cartSubtotal, 340);
  assert.equal(bigTotals.discountAmount, 50);
  assert.equal(bigTotals.deliveryFee, 0);
  assert.equal(bigTotals.grandTotal, 290);
  assert.equal(bigTotals.amountNeededForFreeDelivery, 0);

  const emptyTotals = calculateCartTotals([], null);
  assert.equal(emptyTotals.deliveryFee, 0);
  assert.equal(emptyTotals.amountNeededForFreeDelivery, MIN_ORDER_FREE_DELIVERY);
});

test('mergeCartItem handles variants, stock caps, and utility exclusion', () => {
  const rice = {
    id: 'prod-1',
    name: 'Sona Masoori',
    price: 340,
    mrp: 380,
    unit: '5 kg Bag',
    stock: 3
  };
  const variant1kg = { unit: '1 kg Pack', price: 72, mrp: 80, stock: 2 };
  const variant5kg = { unit: '5 kg Bag', price: 340, mrp: 380, stock: 3 };

  let res = mergeCartItem([], rice, 1, variant1kg);
  assert.equal(res.added, true);
  assert.equal(res.nextCart.length, 1);

  res = mergeCartItem(res.nextCart, rice, 5, variant1kg);
  assert.equal(res.nextCart[0].quantity, 2); // capped at variant stock 2

  res = mergeCartItem(res.nextCart, rice, 1, variant5kg);
  assert.equal(res.nextCart.length, 2); // separate cart item per variant

  const utilRes = mergeCartItem([], { id: 'prod-11', isUtility: true, stock: 999 }, 1);
  assert.equal(utilRes.added, false);
  assert.equal(utilRes.reason, 'invalid_product');
});

test('computeNextDeliveryLabel schedules Weekdays and Weekends properly', () => {
  // Friday 2026-12-11 -> next day is Saturday (weekend)
  const friday = new Date('2026-12-11T08:00:00Z');
  const weekdayLabel = computeNextDeliveryLabel('Weekdays', '06:30 AM', friday);
  assert.match(weekdayLabel, /Mon/i);

  const weekendLabel = computeNextDeliveryLabel('Weekends', '06:30 AM', friday);
  assert.match(weekendLabel, /Sat/i);
});

test('buildOrdersCsv escapes special characters properly', () => {
  const csv = buildOrdersCsv([
    {
      id: 'ORD-1',
      customerName: 'Asha, "Devi"',
      phone: '9849012345',
      address: 'Flat 101, Main Road',
      deliveryType: 'Emergency',
      status: 'Placed',
      paymentMethod: 'COD',
      paymentStatus: 'Unpaid',
      totalAmount: 250,
      items: [{ name: 'Rice', unit: '5 kg', quantity: 1 }]
    }
  ]);

  assert.ok(csv.startsWith('Order ID,Customer Name,'));
  assert.ok(csv.includes('"Asha, ""Devi"""'));
  assert.ok(csv.includes('1x Rice (5 kg)'));
});

test('computeSalesAnalytics excludes cancelled orders from revenue', () => {
  const data = computeSalesAnalytics([
    {
      id: 'ORD-1',
      totalAmount: 300,
      status: 'Delivered',
      isEmergency: true,
      createdAt: '2026-12-10T10:15:00Z'
    },
    {
      id: 'ORD-2',
      totalAmount: 200,
      status: 'Cancelled',
      isEmergency: false,
      createdAt: '2026-12-10T10:30:00Z'
    }
  ]);

  const totalRev = data.reduce((s, d) => s + d.revenue, 0);
  const totalOrders = data.reduce((s, d) => s + d.orders, 0);
  const totalEmergency = data.reduce((s, d) => s + d.emergency, 0);

  assert.equal(totalRev, 300);
  assert.equal(totalOrders, 2);
  assert.equal(totalEmergency, 1);
});

test('restoreOrderStockInProducts restores single, variant, and skips utility items', () => {
  const catalog = [
    {
      id: 'prod-1',
      name: 'Sona Masoori',
      stock: 5,
      variants: [
        { unit: '5 kg Bag', price: 340, stock: 5 },
        { unit: '1 kg Pack', price: 72, stock: 2 }
      ]
    },
    { id: 'prod-3', name: 'Curd', stock: 10 },
    { id: 'prod-11', name: 'Mobile Recharge', isUtility: true, stock: 999 }
  ];

  const orderItems = [
    { productId: 'prod-1', unit: '1 kg Pack', quantity: 3 },
    { productId: 'prod-1', unit: '5 kg Bag', quantity: 2 },
    { productId: 'prod-3', unit: '500 ml', quantity: 4 },
    { productId: 'prod-11', unit: 'Recharge', quantity: 1 }
  ];

  const restored = restoreOrderStockInProducts(catalog, orderItems);
  assert.equal(restored[0].variants[0].stock, 7);
  assert.equal(restored[0].variants[1].stock, 5);
  assert.equal(restored[0].stock, 7);
  assert.equal(restored[1].stock, 14);
  assert.equal(restored[2].stock, 999);
});

test('coupon automatically invalidates when cart subtotal shrinks below threshold', () => {
  const twoPacks = [{ id: 'prod-4', price: 120, quantity: 2 }]; // 240 >= 199 (FIRST50 min)
  const validTotals = calculateCartTotals(twoPacks, 'FIRST50');
  assert.equal(validTotals.activeCoupon?.code, 'FIRST50');
  assert.equal(validTotals.discountAmount, 50);

  const shrunkCart = [{ id: 'prod-4', price: 120, quantity: 1 }]; // 120 < 199 (FIRST50 min)
  const invalidTotals = calculateCartTotals(shrunkCart, 'FIRST50');
  assert.equal(invalidTotals.activeCoupon, null);
  assert.equal(invalidTotals.discountAmount, 0);
  assert.equal(invalidTotals.grandTotal, 120 + BELOW_THRESHOLD_DELIVERY_FEE);
});

test('deductOrderStockInProducts re-deducts stock safely and clamps at zero', () => {
  const catalog = [
    {
      id: 'prod-1',
      name: 'Sona Masoori',
      stock: 4,
      variants: [
        { unit: '5 kg Bag', price: 340, stock: 4 },
        { unit: '1 kg Pack', price: 72, stock: 2 }
      ]
    },
    { id: 'prod-3', name: 'Curd', stock: 3 }
  ];

  const deducted = deductOrderStockInProducts(catalog, [
    { productId: 'prod-1', unit: '5 kg Bag', quantity: 2 },
    { productId: 'prod-1', unit: '1 kg Pack', quantity: 5 },
    { productId: 'prod-3', unit: '500 ml', quantity: 1 }
  ]);

  assert.equal(deducted[0].variants[0].stock, 2);
  assert.equal(deducted[0].variants[1].stock, 0);
  assert.equal(deducted[0].stock, 2);
  assert.equal(deducted[1].stock, 2);
});

test('normalizeUtilityTransaction normalizes DB rows consistently', () => {
  const normalized = normalizeUtilityTransaction({
    id: 'UTIL-1234',
    service_type: 'electricity',
    provider: 'TSSPDCL',
    account_number: '109823471',
    amount: '840',
    customer_name: 'Kavitha',
    customer_phone: '9849012345',
    status: 'Submitted',
    reference_id: 'UTIL-1234',
    created_at: '2026-12-11T10:00:00Z'
  });

  assert.equal(normalized.categoryName, 'Electricity Bill');
  assert.equal(normalized.accountNumber, '109823471');
  assert.equal(normalized.provider, 'TSSPDCL');
  assert.equal(normalized.customerName, 'Kavitha');
  assert.equal(normalized.customerPhone, '9849012345');
  assert.equal(normalized.amount, 840);
});

test('syncCartWithCatalog clamps quantities, refreshes prices, and drops out-of-stock/deleted items', () => {
  const catalog = [
    {
      id: 'prod-1',
      name: 'Sona Masoori',
      price: 360,
      mrp: 400,
      unit: '5 kg Bag',
      stock: 2,
      variants: [
        { unit: '5 kg Bag', price: 360, mrp: 400, stock: 2 },
        { unit: '1 kg Pack', price: 75, mrp: 85, stock: 0 }
      ]
    }
  ];

  const staleCart = [
    { id: 'prod-1', cartItemId: 'prod-1-5kgBag', unit: '5 kg Bag', price: 340, quantity: 5, stock: 10 },
    { id: 'prod-1', cartItemId: 'prod-1-1kgPack', unit: '1 kg Pack', price: 72, quantity: 1, stock: 5 },
    { id: 'prod-deleted', unit: '1 Pack', price: 20, quantity: 2, stock: 5 }
  ];

  const synced = syncCartWithCatalog(staleCart, catalog);
  assert.equal(synced.length, 1);
  assert.equal(synced[0].price, 360);
  assert.equal(synced[0].stock, 2);
  assert.equal(synced[0].quantity, 2);
});

test('checkDeliveryZone applies zone fees and enforces strict PIN serviceability', () => {
  const zones = [
    {
      pincode: '500033',
      areaName: 'Jubilee Hills',
      deliveryFee: 15,
      freeDeliveryMin: 249,
      emergencyEnabled: true,
      estimatedMins: 12,
      isActive: true
    },
    {
      pincode: '500099',
      areaName: 'Inactive Zone',
      deliveryFee: 25,
      freeDeliveryMin: 299,
      emergencyEnabled: false,
      estimatedMins: 20,
      isActive: false
    }
  ];

  const matched = checkDeliveryZone('500 033', zones, true);
  assert.equal(matched.matched, true);
  assert.equal(matched.allowed, true);
  assert.equal(matched.areaName, 'Jubilee Hills');
  assert.equal(matched.deliveryFee, 15);
  assert.equal(matched.freeDeliveryMin, 249);

  const blocked = checkDeliveryZone('500099', zones, true);
  assert.equal(blocked.matched, false);
  assert.equal(blocked.allowed, false);
  assert.match(blocked.reason, /outside/i);

  const relaxed = checkDeliveryZone('500001', zones, false);
  assert.equal(relaxed.matched, false);
  assert.equal(relaxed.allowed, true);

  const zoneTotals = calculateCartTotals([{ price: 200, quantity: 1 }], null, matched);
  assert.equal(zoneTotals.deliveryFee, 15);
  assert.equal(zoneTotals.amountNeededForFreeDelivery, 49);
});

test('computeGstBreakdown extracts inclusive CGST and SGST accurately', () => {
  const catalog = [
    { id: 'p-oil', category: 'Oils & Staples', gstRate: 5, costPrice: 120 },
    { id: 'p-milk', category: 'Dairy & Fresh', gstRate: 0, costPrice: 28 }
  ];
  const breakdown = computeGstBreakdown(
    [
      { productId: 'p-oil', price: 210, quantity: 1 },
      { productId: 'p-milk', price: 32, quantity: 1 }
    ],
    catalog
  );

  // 210 inclusive of 5% GST => tax = (210 * 5) / 105 = 10; CGST 5 + SGST 5
  assert.equal(breakdown.grossTotal, 242);
  assert.equal(breakdown.totalTax, 10);
  assert.equal(breakdown.cgst, 5);
  assert.equal(breakdown.sgst, 5);
  assert.equal(breakdown.taxableSubtotal, 232);
});

test('validateUtrNumber normalizes valid alphanumeric UTRs and rejects malformed ones', () => {
  const emptyCheck = validateUtrNumber('   ');
  assert.equal(emptyCheck.valid, false);

  const shortCheck = validateUtrNumber('123');
  assert.equal(shortCheck.valid, false);

  const okCheck = validateUtrNumber(' 4123 8890 ab12 ');
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.value, '41238890AB12');
});

test('getFrequentOrderItems ranks in-stock items and excludes cancelled orders', () => {
  const catalog = [
    { id: 'p1', name: 'Milk', unit: '500 ml', price: 32, stock: 10 },
    { id: 'p2', name: 'Curd', unit: '500 g', price: 45, stock: 5 },
    { id: 'p3', name: 'Ghee', unit: '500 ml', price: 320, stock: 0 }
  ];
  const orders = [
    { status: 'Delivered', items: [{ productId: 'p1', unit: '500 ml', quantity: 2 }] },
    { status: 'Delivered', items: [{ productId: 'p2', unit: '500 g', quantity: 5 }] },
    { status: 'Delivered', items: [{ productId: 'p3', unit: '500 ml', quantity: 10 }] },
    { status: 'Cancelled', items: [{ productId: 'p1', unit: '500 ml', quantity: 50 }] }
  ];

  const frequent = getFrequentOrderItems(orders, catalog, 5);
  assert.equal(frequent.length, 2);
  assert.equal(frequent[0].product.id, 'p2');
  assert.equal(frequent[0].orderCount, 5);
  assert.equal(frequent[1].product.id, 'p1');
  assert.equal(frequent[1].orderCount, 2);
});

test('buildDueMorningSubscriptions skips skippedDates, already dispatched, and non-matching weekdays', () => {
  // 2026-12-12 is a Saturday
  const saturday = '2026-12-12';
  const subs = [
    {
      id: 'sub-1',
      status: 'Active',
      frequency: 'Daily',
      productName: 'Milk',
      unit: '500 ml',
      quantity: 2,
      price: 32,
      skippedDates: [],
      lastDispatchedDate: null
    },
    {
      id: 'sub-2',
      status: 'Active',
      frequency: 'Daily',
      productName: 'Curd',
      unit: '500 g',
      quantity: 1,
      price: 45,
      skippedDates: [saturday],
      lastDispatchedDate: null
    },
    {
      id: 'sub-3',
      status: 'Active',
      frequency: 'Weekdays',
      productName: 'Eggs',
      unit: '6 pcs',
      quantity: 1,
      price: 48,
      skippedDates: [],
      lastDispatchedDate: null
    },
    {
      id: 'sub-4',
      status: 'Active',
      frequency: 'Weekends',
      productName: 'Bread',
      unit: '1 Loaf',
      quantity: 1,
      price: 40,
      skippedDates: [],
      lastDispatchedDate: saturday
    }
  ];

  const manifest = buildDueMorningSubscriptions(subs, saturday);
  assert.equal(manifest.targetDateIso, saturday);
  assert.equal(manifest.dueSubscriptions.length, 1);
  assert.equal(manifest.dueSubscriptions[0].id, 'sub-1');
  assert.equal(manifest.totalsByUnit['Milk (500 ml)'], 2);
  assert.equal(manifest.totalValue, 64);
});

test('computeRiderCollectionSummary groups unsettled delivered paid orders by payment channel', () => {
  const riders = [{ id: 'r-1', name: 'Raju' }];
  const orders = [
    {
      id: 'ORD-1',
      status: 'Delivered',
      paymentStatus: 'Paid',
      paymentMethod: 'Cash on Delivery',
      assignedRiderId: 'r-1',
      totalAmount: 250,
      settlementBatchId: null
    },
    {
      id: 'ORD-2',
      status: 'Delivered',
      paymentStatus: 'Paid',
      paymentMethod: 'Doorstep UPI Scanner',
      assignedRiderId: 'r-1',
      totalAmount: 150,
      settlementBatchId: null
    },
    {
      id: 'ORD-3',
      status: 'Delivered',
      paymentStatus: 'Paid',
      paymentMethod: 'Cash on Delivery',
      assignedRiderId: 'r-1',
      totalAmount: 999,
      settlementBatchId: 'SET-01'
    },
    {
      id: 'ORD-4',
      status: 'Out for Delivery',
      paymentStatus: 'Paid',
      paymentMethod: 'Cash on Delivery',
      assignedRiderId: 'r-1',
      totalAmount: 500,
      settlementBatchId: null
    }
  ];

  const summary = computeRiderCollectionSummary(orders, riders);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].riderName, 'Raju');
  assert.equal(summary[0].cashAmount, 250);
  assert.equal(summary[0].upiAmount, 150);
  assert.equal(summary[0].totalAmount, 400);
  assert.deepEqual(summary[0].orderIds, ['ORD-1', 'ORD-2']);
});

test('computeSalesAnalytics tracks gross profit from product costPrice and discounts', () => {
  const catalog = [{ id: 'p-rice', price: 400, costPrice: 320 }];
  const analytics = computeSalesAnalytics(
    [
      {
        id: 'O1',
        createdAt: '2026-12-11T10:00:00.000Z',
        status: 'Delivered',
        totalAmount: 380,
        discountAmount: 20,
        isEmergency: true,
        items: [{ productId: 'p-rice', price: 400, costPrice: 320, quantity: 1 }]
      }
    ],
    catalog
  );

  assert.equal(analytics.length, 1);
  assert.equal(analytics[0].revenue, 380);
  assert.equal(analytics[0].profit, 60);
  assert.equal(analytics[0].emergency, 1);
});

test('calculateCartTotals adds ₹10 Emergency Delivery fee above and below free-delivery threshold', () => {
  assert.equal(EMERGENCY_DELIVERY_FEE, 10);

  const normalFree = calculateCartTotals([{ price: 300, quantity: 1 }], null, {}, 'Normal');
  assert.equal(normalFree.deliveryFee, 0);
  assert.equal(normalFree.emergencyFee, 0);
  assert.equal(normalFree.grandTotal, 300);

  const emergencyOverThreshold = calculateCartTotals([{ price: 300, quantity: 1 }], null, {}, 'Emergency');
  assert.equal(emergencyOverThreshold.deliveryFee, 0);
  assert.equal(emergencyOverThreshold.emergencyFee, 10);
  assert.equal(emergencyOverThreshold.grandTotal, 310);

  const emergencyBelowThreshold = calculateCartTotals([{ price: 100, quantity: 1 }], null, {}, 'Emergency');
  assert.equal(emergencyBelowThreshold.deliveryFee, BELOW_THRESHOLD_DELIVERY_FEE);
  assert.equal(emergencyBelowThreshold.emergencyFee, 10);
  assert.equal(emergencyBelowThreshold.grandTotal, 100 + BELOW_THRESHOLD_DELIVERY_FEE + 10);

  const csv = buildOrdersCsv([
    {
      id: 'ORD-EMG',
      customerName: 'Asha',
      deliveryType: 'Emergency',
      deliveryFee: 0,
      emergencyFee: 10,
      totalAmount: 310,
      items: []
    }
  ]);
  assert.match(csv, /Emergency Fee/);
  assert.match(csv, /,0,10,310,/);
});
