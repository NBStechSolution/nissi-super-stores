import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_ORDER_FREE_DELIVERY,
  BELOW_THRESHOLD_DELIVERY_FEE,
  isManagementRole,
  isStaffRole,
  normalizePhoneDigits,
  validateAndComputeCoupon,
  calculateCartTotals,
  mergeCartItem,
  computeNextDeliveryLabel,
  buildOrdersCsv,
  computeSalesAnalytics,
  restoreOrderStockInProducts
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
