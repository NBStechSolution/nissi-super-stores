import { supabase, isSupabaseConfigured } from './supabaseClient';
import { getCurrentAuthSession } from './supabaseAuth';

const mapVariantRow = (row) => ({
  variantId: row.id,
  id: row.id,
  productId: row.product_id,
  unit: row.unit,
  price: Number(row.price),
  mrp: Number(row.mrp ?? row.price),
  stock: Number(row.stock ?? 0),
  lowStockThreshold: Number(row.low_stock_threshold ?? 5),
  costPrice: Number(row.cost_price ?? 0),
  gstRate: Number(row.gst_rate ?? 0),
  isActive: Boolean(row.is_active)
});

export const mapOrderRow = (row, catalogProducts = []) => {
  if (!row) return null;

  const enrichedItems = (Array.isArray(row.items) ? row.items : []).map((item) => {
    const prodId = item.productId || item.id;
    const matchedProd = catalogProducts.find((p) => p.id === prodId);
    return {
      ...item,
      id: item.id || prodId,
      productId: prodId,
      name: item.name || matchedProd?.name || item.unit || 'Kirana Item',
      nameTe: item.nameTe || matchedProd?.nameTe || item.name || '',
      image2D: item.image2D || matchedProd?.image2D || ''
    };
  });

  return {
    id: row.id,
    customerName: row.customer_name || 'Customer',
    phone: row.phone || '',
    address: row.address || '',
    pincode: row.pincode || '',
    items: enrichedItems,
    subtotal: Number(row.subtotal || 0),
    discountAmount: Number(row.discount_amount || 0),
    appliedCoupon: row.applied_coupon || null,
    deliveryFee: Number(row.delivery_fee || 0),
    emergencyFee: Number(row.emergency_fee || 0),
    totalAmount: Number(row.total_amount || 0),
    deliveryType: row.delivery_type || 'Normal',
    status: row.status || 'Placed',
    placedAt: row.created_at
      ? new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : 'Today',
    deliveryWindow: row.delivery_window || 'Within 15 Mins',
    isEmergency: Boolean(row.is_emergency),
    paymentMethod: row.payment_method || 'Doorstep UPI Scanner',
    paymentStatus: row.payment_status || 'Unpaid (Collect at Doorstep)',
    upiId: row.upi_id || 'abicharan07@axl',
    utr: row.utr || row.customer_utr || '',
    customerUtr: row.customer_utr || row.utr || '',
    gstAmount: Number(row.gst_amount || 0),
    settlementBatchId: row.settlement_batch_id || null,
    settledAt: row.settled_at || null,
    paymentProof: row.payment_proof || null,
    assignedRider: row.assigned_rider || null,
    assignedRiderId: row.assigned_rider_id || null,
    customerAccessToken: row.customer_access_token || null,
    deliveredAt: row.delivered_at
      ? new Date(row.delivered_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : null,
    paidAt: row.paid_at
      ? new Date(row.paid_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

/**
 * Fetch products from Supabase 'products' table if configured
 */
export async function fetchProductsFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Supabase products fetch warning:', error.message);
      return null;
    }
    if (Array.isArray(data)) {
      return data.map((row) => ({
        id: row.id,
        name: row.name,
        nameTe: row.name_te || row.nameTe,
        category: row.category,
        price: Number(row.price),
        mrp: Number(row.mrp || row.price),
        unit: row.unit,
        stock: Number(row.stock),
        lowStockThreshold: Number(row.low_stock_threshold ?? row.lowStockThreshold ?? 5),
        badge: row.badge,
        description: row.description,
        image2D: row.image_2d || row.image2D,
        fallbackEmoji: row.fallback_emoji || row.fallbackEmoji || '🛒',
        imageBg: row.image_bg || row.imageBg || '#F5F5F0',
        costPrice: Number(row.cost_price ?? row.costPrice ?? 0),
        gstRate: Number(row.gst_rate ?? row.gstRate ?? 0),
        hsnCode: row.hsn_code || row.hsnCode || ''
      }));
    }
  } catch (err) {
    console.warn('Supabase products fetch error:', err);
  }
  return null;
}

/**
 * Fetch active product variants from Supabase
 */
export async function fetchProductVariantsFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return null;

  try {
    const { data, error } = await supabase
      .from('product_variants')
      .select('id, product_id, unit, price, mrp, stock, low_stock_threshold, cost_price, gst_rate, is_active')
      .eq('is_active', true)
      .order('product_id')
      .order('price');

    if (error) {
      console.warn('Supabase product variants fetch warning:', error.message);
      return null;
    }

    if (!Array.isArray(data)) {
      return [];
    }

    return data.map(mapVariantRow);
  } catch (err) {
    console.warn('Supabase product variants fetch error:', err);
    return null;
  }
}

/**
 * Save or update product AND its product_variants in Supabase so every item can be ordered via create_secure_order
 */
export async function saveProductToSupabase(product) {
  if (!isSupabaseConfigured || !supabase || !product || product.isUtility) {
    return { ok: false, variants: null };
  }
  try {
    const productId = String(product.id);
    const row = {
      id: productId,
      name: product.name || 'New Product',
      name_te: product.nameTe || product.name || '',
      category: product.category || 'grocery',
      price: Number(product.price) || 0,
      mrp: Number(product.mrp ?? product.price) || 0,
      unit: product.unit || '1 Unit',
      stock: Math.max(0, Number(product.stock) || 0),
      low_stock_threshold: Math.max(0, Number(product.lowStockThreshold ?? 5)),
      badge: product.badge || '',
      description: product.description || '',
      image_2d: product.image2D || '',
      fallback_emoji: product.fallbackEmoji || '🛒',
      image_bg: product.imageBg || '#F5F5F0',
      cost_price: Math.max(0, Number(product.costPrice) || 0),
      gst_rate: Math.max(0, Number(product.gstRate) || 0),
      hsn_code: String(product.hsnCode || '').trim()
    };

    const { error } = await supabase.from('products').upsert(row);
    if (error) {
      console.warn('Supabase product save warning:', error.message);
      return { ok: false, variants: null };
    }

    const variantsToSync =
      Array.isArray(product.variants) && product.variants.length > 0
        ? product.variants
        : [
            {
              unit: row.unit,
              price: row.price,
              mrp: row.mrp,
              stock: row.stock,
              lowStockThreshold: row.low_stock_threshold,
              costPrice: row.cost_price,
              gstRate: row.gst_rate
            }
          ];

    const variantRows = variantsToSync.map((v) => ({
      product_id: productId,
      unit: String(v.unit || row.unit).trim(),
      price: Math.max(0, Number(v.price ?? row.price) || 0),
      mrp: Math.max(0, Number(v.mrp ?? v.price ?? row.mrp) || 0),
      stock: Math.max(0, Number(v.stock ?? row.stock) || 0),
      low_stock_threshold: Math.max(0, Number(v.lowStockThreshold ?? row.low_stock_threshold) || 5),
      cost_price: Math.max(0, Number(v.costPrice ?? row.cost_price) || 0),
      gst_rate: Math.max(0, Number(v.gstRate ?? row.gst_rate) || 0),
      is_active: true,
      updated_at: new Date().toISOString()
    }));

    const { data: savedVariants, error: varError } = await supabase
      .from('product_variants')
      .upsert(variantRows, { onConflict: 'product_id,unit' })
      .select('id, product_id, unit, price, mrp, stock, low_stock_threshold, cost_price, gst_rate, is_active');

    if (varError) {
      console.warn('Supabase product variants save warning:', varError.message);
      return { ok: true, variants: null };
    }

    const activeUnits = new Set(variantRows.map((v) => v.unit));
    const { data: existingVariants } = await supabase
      .from('product_variants')
      .select('id, unit')
      .eq('product_id', productId)
      .eq('is_active', true);

    const deactivatedIds = (existingVariants || [])
      .filter((v) => !activeUnits.has(v.unit))
      .map((v) => v.id);

    if (deactivatedIds.length > 0) {
      await supabase
        .from('product_variants')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .in('id', deactivatedIds);
    }

    return {
      ok: true,
      variants: Array.isArray(savedVariants) ? savedVariants.map(mapVariantRow) : null
    };
  } catch (err) {
    console.warn('Supabase product save error:', err);
    return { ok: false, variants: null };
  }
}

/**
 * Delete product from Supabase 'products' table
 */
export async function deleteProductFromSupabase(productId) {
  if (!isSupabaseConfigured || !supabase || !productId) return false;
  try {
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', String(productId));

    if (error) {
      console.warn('Supabase product delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Supabase product delete error:', err);
    return false;
  }
}

/**
 * Fetch orders visible to authenticated Management or Staff (via RLS)
 */
export async function fetchOrdersFromSupabase(catalogProducts = []) {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Supabase orders fetch warning:', error.message);
      return null;
    }
    if (Array.isArray(data)) {
      return data.map((row) => mapOrderRow(row, catalogProducts)).filter(Boolean);
    }
    return [];
  } catch (err) {
    console.warn('Supabase orders fetch error:', err);
    return null;
  }
}

/**
 * Fetch orders belonging to a customer browser via per-order secret tokens (bypasses global SELECT restriction safely)
 */
export async function fetchCustomerOrdersFromSupabase(orderTokens = [], catalogProducts = []) {
  if (!isSupabaseConfigured || !supabase || !Array.isArray(orderTokens) || orderTokens.length === 0) {
    return null;
  }

  try {
    const { data, error } = await supabase.rpc('get_customer_orders', {
      p_order_tokens: orderTokens
    });

    if (error) {
      console.warn('Supabase customer orders fetch warning:', error.message);
      return null;
    }

    return Array.isArray(data)
      ? data.map((row) => mapOrderRow(row, catalogProducts)).filter(Boolean)
      : [];
  } catch (err) {
    console.warn('Supabase customer orders fetch error:', err);
    return null;
  }
}

/**
 * Create an order through the secure Supabase transaction.
 */
export async function createSecureOrderInSupabase({
  customerName,
  phone,
  address,
  pincode,
  deliveryType,
  paymentMethod,
  upiRef,
  items,
  appliedCoupon
}) {
  if (!isSupabaseConfigured || !supabase) {
    return { order: null, error: 'Supabase is not configured.' };
  }

  try {
    const { data, error } = await supabase.rpc('create_secure_order', {
      p_customer_name: customerName || '',
      p_phone: phone || '',
      p_address: address || '',
      p_delivery_type: deliveryType || 'Normal',
      p_payment_method: paymentMethod || 'Doorstep UPI Scanner',
      p_items: items || [],
      p_applied_coupon: appliedCoupon || null,
      p_pincode: pincode || '',
      p_upi_ref: upiRef || ''
    });

    if (error) {
      console.warn('Supabase secure order error:', error.message);
      return { order: null, error: error.message || 'Unable to place order.' };
    }

    return { order: data || null, error: null };
  } catch (err) {
    console.warn('Supabase secure order exception:', err);
    return { order: null, error: err?.message || 'Unable to place order.' };
  }
}

/**
 * Cancel a customer order safely via token-verified RPC (restores stock)
 */
export async function cancelCustomerOrderInSupabase(orderId, token) {
  if (!isSupabaseConfigured || !supabase || !orderId || !token) {
    return { order: null, error: 'Missing tracking verification token.' };
  }

  try {
    const { data, error } = await supabase.rpc('cancel_customer_order', {
      p_order_id: orderId,
      p_token: token
    });

    if (error) {
      console.warn('Supabase cancel customer order warning:', error.message);
      return { order: null, error: error.message };
    }

    return { order: data || null, error: null };
  } catch (err) {
    return { order: null, error: err?.message || 'Failed to cancel order.' };
  }
}

/**
 * Update order status in Supabase (authenticated management / assigned staff)
 */
export async function updateOrderStatusInSupabase(orderId, status) {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, order: null, error: 'Supabase is not configured.' };
  }
  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc('admin_update_order_status', {
      p_order_id: orderId,
      p_status: status,
      p_note: `Status updated to ${status}`
    });
    if (!rpcError) {
      return { ok: true, order: rpcData || null, error: null };
    }

    const nowIso = new Date().toISOString();
    const payload = { status, updated_at: nowIso };
    if (status === 'Delivered') {
      payload.delivered_at = nowIso;
    }

    const { data, error } = await supabase
      .from('orders')
      .update(payload)
      .eq('id', orderId)
      .select()
      .single();

    if (error) {
      console.warn('Supabase updateOrderStatus error:', error.message);
      return { ok: false, order: null, error: error.message };
    }
    return { ok: true, order: data || null, error: null };
  } catch (err) {
    console.warn('Supabase updateOrderStatus exception:', err);
    return { ok: false, order: null, error: err?.message || 'Failed to update order status.' };
  }
}

/**
 * Update order payment status in Supabase
 */
export async function updateOrderPaymentInSupabase(orderId, paymentStatus, utr = '') {
  if (!isSupabaseConfigured || !supabase) return false;
  try {
    const nowIso = new Date().toISOString();
    const updatePayload = {
      payment_status: paymentStatus,
      updated_at: nowIso
    };
    if (utr) updatePayload.utr = utr;
    if (paymentStatus === 'Paid') updatePayload.paid_at = nowIso;

    const { error } = await supabase
      .from('orders')
      .update(updatePayload)
      .eq('id', orderId);

    if (error) {
      console.warn('Supabase updateOrderPayment error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Supabase updateOrderPayment exception:', err);
    return false;
  }
}

/**
 * Store settings sync
 */
export async function fetchStoreSettingsFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase
      .from('store_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      console.warn('Could not load store settings:', error.message);
      return null;
    }
    return data || null;
  } catch (err) {
    console.warn('Could not load store settings:', err);
    return null;
  }
}

export async function updateStoreSettingsInSupabase(changes) {
  if (!isSupabaseConfigured || !supabase) return false;
  try {
    const { data, error } = await supabase
      .from('store_settings')
      .upsert(
        {
          id: 1,
          ...changes,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      )
      .select('id')
      .single();

    if (error) {
      console.warn('Could not update store settings:', error.message);
      return false;
    }
    return data?.id === 1;
  } catch (err) {
    console.warn('Could not update store settings:', err);
    return false;
  }
}

export function subscribeToStoreSettings(onUpdate) {
  return createTableSubscriber('store_settings', (payload) => {
    if (onUpdate && payload?.new) onUpdate(payload.new);
  });
}

/**
 * Rider Management: calls rider-management Edge Function if deployed, with safe direct Supabase fallback
 */
async function invokeRiderEdgeFunction(path, options = {}) {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const session = await getCurrentAuthSession();
    const token = session?.access_token;
    if (!token) return null;

    const baseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()?.replace(/\/+$/, '');
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
    if (!baseUrl || !anonKey) return null;

    const res = await fetch(`${baseUrl}/functions/v1/rider-management${path}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: anonKey
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    if (!res.ok) return null;
    const json = await res.json();
    return json?.ok ? json : null;
  } catch {
    return null;
  }
}

export async function fetchRidersFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return [];

  const edgeRes = await invokeRiderEdgeFunction('/riders');
  if (edgeRes?.riders) {
    return edgeRes.riders;
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, role, status')
      .in('role', ['staff', 'rider'])
      .order('full_name', { ascending: true });

    if (error || !Array.isArray(data)) return [];
    return data.map((r) => ({
      id: r.id,
      name: r.full_name || r.email || 'Delivery Rider',
      email: r.email || null,
      phone: r.phone || null,
      role: r.role || 'staff',
      status: r.status || 'available'
    }));
  } catch {
    return [];
  }
}

export async function assignOrderToRiderInSupabase(orderId, rider, currentOrderStatus = '') {
  if (!isSupabaseConfigured || !supabase || !orderId || !rider) return null;

  const edgeRes = await invokeRiderEdgeFunction(`/riders/${encodeURIComponent(rider.id)}/assign`, {
    method: 'POST',
    body: { order_id: orderId }
  });

  if (edgeRes?.order) {
    return edgeRes.order;
  }

  try {
    const riderLabel = rider.phone ? `${rider.name} (${rider.phone})` : rider.name;
    const updateFields = {
      assigned_rider_id: rider.id,
      assigned_rider: riderLabel,
      updated_at: new Date().toISOString()
    };
    if (currentOrderStatus === 'Placed') {
      updateFields.status = 'Confirmed';
    }

    const { data, error } = await supabase
      .from('orders')
      .update(updateFields)
      .eq('id', orderId)
      .select()
      .single();

    if (error) {
      console.warn('Failed to assign rider:', error.message);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export async function updateRiderStatusInSupabase(riderId, status) {
  if (!isSupabaseConfigured || !supabase || !riderId) return false;

  const edgeRes = await invokeRiderEdgeFunction(`/riders/${encodeURIComponent(riderId)}/status`, {
    method: 'POST',
    body: { status }
  });

  if (edgeRes?.ok) return true;

  try {
    const { error } = await supabase
      .from('profiles')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', riderId);

    return !error;
  } catch {
    return false;
  }
}

/**
 * Morning Subscriptions sync
 */
export async function createSubscriptionInSupabase(sub, token) {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase.rpc('create_customer_subscription', {
      p_id: sub.id,
      p_customer_name: sub.customerName || 'Valued Customer',
      p_phone: sub.phone || '',
      p_product_id: sub.productId || null,
      p_product_name: sub.productName,
      p_product_name_te: sub.productNameTe || sub.productName,
      p_unit: sub.unit,
      p_price: Number(sub.price || 0),
      p_quantity: Number(sub.quantity || 1),
      p_frequency: sub.frequency || 'Daily',
      p_delivery_time: sub.deliveryTime || '06:30 AM',
      p_address: sub.address || 'Doorstep Delivery',
      p_next_delivery: sub.nextDelivery || 'Tomorrow, 6:30 AM',
      p_token: token
    });
    if (error) return null;
    return data;
  } catch {
    return null;
  }
}

export async function fetchSubscriptionsFromSupabase(token, isManagement = false) {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    if (isManagement) {
      const { data, error } = await supabase
        .from('subscriptions')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) return null;
      return data;
    }
    if (!token) return null;
    const { data, error } = await supabase.rpc('get_customer_subscriptions', {
      p_tokens: [token]
    });
    if (error) return null;
    return data;
  } catch {
    return null;
  }
}

export async function updateSubscriptionStatusInSupabase(id, token, status) {
  if (!isSupabaseConfigured || !supabase || !token) return false;
  try {
    const { error } = await supabase.rpc('update_customer_subscription_status', {
      p_id: id,
      p_token: token,
      p_status: status
    });
    return !error;
  } catch {
    return false;
  }
}

export async function deleteSubscriptionInSupabase(id, token) {
  if (!isSupabaseConfigured || !supabase || !token) return false;
  try {
    const { error } = await supabase.rpc('delete_customer_subscription', {
      p_id: id,
      p_token: token
    });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Utility Bill & Recharge transactions sync
 */
export async function createUtilityTransactionInSupabase({
  serviceType,
  provider,
  accountNumber,
  amount,
  customerName,
  customerPhone,
  token
}) {
  if (!isSupabaseConfigured || !supabase || !token) {
    return { txn: null, error: 'Supabase is not configured.' };
  }
  try {
    const { data, error } = await supabase.rpc('create_utility_transaction', {
      p_service_type: serviceType,
      p_provider: provider,
      p_account_number: accountNumber,
      p_amount: Number(amount),
      p_customer_phone: customerPhone || '',
      p_token: token,
      p_customer_name: customerName || 'Customer'
    });
    if (error) {
      return { txn: null, error: error.message || 'Could not record utility request.' };
    }
    return { txn: data || null, error: null };
  } catch (err) {
    return { txn: null, error: err?.message || 'Could not record utility request.' };
  }
}

export async function fetchUtilityTransactionsFromSupabase(token, isManagement = false) {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    if (isManagement) {
      const { data, error } = await supabase
        .from('utility_transactions')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) return null;
      return data;
    }
    if (!token) return null;
    const { data, error } = await supabase.rpc('get_customer_utility_transactions', {
      p_token: token
    });
    if (error) return null;
    return data;
  } catch {
    return null;
  }
}

export async function updateUtilityTransactionStatusInSupabase(id, status) {
  if (!isSupabaseConfigured || !supabase || !id) return false;
  try {
    const { error } = await supabase
      .from('utility_transactions')
      .update({ status })
      .eq('id', id);
    return !error;
  } catch {
    return false;
  }
}

export async function updateSubscriptionStatusByAdminInSupabase(id, status) {
  if (!isSupabaseConfigured || !supabase || !id) return false;
  try {
    const { error } = await supabase
      .from('subscriptions')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id);
    return !error;
  } catch {
    return false;
  }
}

export async function deleteSubscriptionByAdminInSupabase(id) {
  if (!isSupabaseConfigured || !supabase || !id) return false;
  try {
    const { error } = await supabase
      .from('subscriptions')
      .delete()
      .eq('id', id);
    return !error;
  } catch {
    return false;
  }
}

function createTableSubscriber(tableName, onPayload) {
  if (!isSupabaseConfigured || !supabase) return () => {};
  try {
    const channel = supabase
      .channel(`public:${tableName}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: tableName }, (payload) => {
        if (onPayload) onPayload(payload);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch (err) {
    console.warn(`Supabase realtime ${tableName} subscription failed:`, err);
    return () => {};
  }
}

export function subscribeToOrders(onUpdate) {
  return createTableSubscriber('orders', onUpdate);
}

export function subscribeToProducts(onUpdate) {
  return createTableSubscriber('products', onUpdate);
}

export function subscribeToProductVariants(onUpdate) {
  return createTableSubscriber('product_variants', onUpdate);
}

export function subscribeToSubscriptions(onUpdate) {
  return createTableSubscriber('subscriptions', onUpdate);
}

export function subscribeToUtilityTransactions(onUpdate) {
  return createTableSubscriber('utility_transactions', onUpdate);
}

export function subscribeToRiderProfiles(onUpdate) {
  return createTableSubscriber('profiles', onPayloadWrapper(onUpdate));
}

export function subscribeToDeliveryZones(onUpdate) {
  return createTableSubscriber('delivery_zones', onUpdate);
}

export function subscribeToRiderSettlements(onUpdate) {
  return createTableSubscriber('rider_settlements', onUpdate);
}

/**
 * Upload compressed image (File or data URL) to Supabase Storage bucket ('product-images')
 */
export async function uploadProductImageToSupabase(fileOrDataUrl, productKey = 'item') {
  if (!isSupabaseConfigured || !supabase || !fileOrDataUrl) return null;
  try {
    let blob = null;
    if (typeof fileOrDataUrl === 'string' && fileOrDataUrl.startsWith('data:')) {
      const response = await fetch(fileOrDataUrl);
      blob = await response.blob();
    } else if (typeof Blob !== 'undefined' && fileOrDataUrl instanceof Blob) {
      blob = fileOrDataUrl;
    }
    if (!blob) return null;

    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    const safeKey = String(productKey).replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = `${safeKey || 'product'}-${Date.now()}.${ext}`;

    const { error } = await supabase.storage
      .from('product-images')
      .upload(filePath, blob, { upsert: true, contentType: blob.type || 'image/jpeg' });

    if (error) {
      console.warn('Supabase storage upload warning:', error.message);
      return null;
    }

    const { data } = supabase.storage.from('product-images').getPublicUrl(filePath);
    return data?.publicUrl || null;
  } catch (err) {
    console.warn('Supabase storage upload error:', err);
    return null;
  }
}

/**
 * Delivery Zones sync
 */
export async function fetchDeliveryZonesFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase
      .from('delivery_zones')
      .select('*')
      .order('pincode', { ascending: true });
    if (error || !Array.isArray(data)) return null;
    return data.map((z) => ({
      pincode: z.pincode,
      areaName: z.area_name,
      deliveryFee: Number(z.delivery_fee ?? 10),
      freeDeliveryMin: Number(z.free_delivery_min ?? 199),
      emergencyEnabled: z.emergency_enabled !== false,
      estimatedMins: Number(z.estimated_mins ?? 15),
      isActive: z.is_active !== false
    }));
  } catch {
    return null;
  }
}

export async function saveDeliveryZoneInSupabase(zone) {
  if (!isSupabaseConfigured || !supabase || !zone?.pincode) return false;
  try {
    const { error } = await supabase.from('delivery_zones').upsert(
      {
        pincode: String(zone.pincode).trim(),
        area_name: String(zone.areaName || 'Service Area').trim(),
        delivery_fee: Math.max(0, Number(zone.deliveryFee ?? 10)),
        free_delivery_min: Math.max(0, Number(zone.freeDeliveryMin ?? 199)),
        emergency_enabled: zone.emergencyEnabled !== false,
        estimated_mins: Math.max(5, Number(zone.estimatedMins ?? 15)),
        is_active: zone.isActive !== false,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'pincode' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function deleteDeliveryZoneInSupabase(pincode) {
  if (!isSupabaseConfigured || !supabase || !pincode) return false;
  try {
    const { error } = await supabase.from('delivery_zones').delete().eq('pincode', String(pincode));
    return !error;
  } catch {
    return false;
  }
}

/**
 * Subscription Skip Date & Batch Dispatch RPCs
 */
export async function toggleSubscriptionSkipDateInSupabase(id, token, dateIso) {
  if (!isSupabaseConfigured || !supabase || !id || !token || !dateIso) return null;
  try {
    const { data, error } = await supabase.rpc('toggle_subscription_skip_date', {
      p_id: id,
      p_token: token,
      p_date: dateIso
    });
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

export async function markSubscriptionsDispatchedInSupabase(subIds, dateIso) {
  if (!isSupabaseConfigured || !supabase || !Array.isArray(subIds) || subIds.length === 0) return false;
  try {
    const { error } = await supabase.rpc('admin_mark_subscriptions_dispatched', {
      p_sub_ids: subIds,
      p_date: dateIso
    });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Out-of-stock Restock Alerts
 */
export async function registerStockAlertInSupabase(productId, phone, token) {
  if (!isSupabaseConfigured || !supabase || !productId || !token) return false;
  try {
    const { error } = await supabase.rpc('register_stock_alert', {
      p_product_id: productId,
      p_phone: phone || '',
      p_token: token
    });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Rider Settlements
 */
export async function fetchRiderSettlementsFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase
      .from('rider_settlements')
      .select('*')
      .order('created_at', { ascending: false });
    if (error || !Array.isArray(data)) return null;
    return data.map((s) => ({
      id: s.id,
      riderId: s.rider_id,
      riderName: s.rider_name,
      cashAmount: Number(s.cash_amount || 0),
      upiAmount: Number(s.upi_amount || 0),
      cardAmount: Number(s.card_amount || 0),
      orderIds: Array.isArray(s.order_ids) ? s.order_ids : [],
      notes: s.notes || '',
      createdAt: s.created_at
    }));
  } catch {
    return null;
  }
}

export async function settleRiderOrdersInSupabase({
  riderId,
  riderName,
  orderIds,
  cashAmount,
  upiAmount,
  cardAmount,
  notes
}) {
  if (!isSupabaseConfigured || !supabase || !Array.isArray(orderIds) || orderIds.length === 0) return null;
  try {
    const { data, error } = await supabase.rpc('admin_settle_rider_orders', {
      p_rider_id: riderId || null,
      p_rider_name: riderName || 'Delivery Partner',
      p_order_ids: orderIds,
      p_cash_amount: Number(cashAmount || 0),
      p_upi_amount: Number(upiAmount || 0),
      p_card_amount: Number(cardAmount || 0),
      p_notes: notes || ''
    });
    if (error || !data) return null;
    return {
      id: data.id,
      riderId: data.rider_id,
      riderName: data.rider_name,
      cashAmount: Number(data.cash_amount || 0),
      upiAmount: Number(data.upi_amount || 0),
      cardAmount: Number(data.card_amount || 0),
      orderIds: Array.isArray(data.order_ids) ? data.order_ids : [],
      notes: data.notes || '',
      createdAt: data.created_at
    };
  } catch {
    return null;
  }
}

export async function fetchOrderEventsFromSupabase(orderId, token = null, isAdminOrStaff = false) {
  if (!isSupabaseConfigured || !supabase || !orderId) return [];
  try {
    if (isAdminOrStaff) {
      const { data, error } = await supabase
        .from('order_events')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true });
      if (error || !Array.isArray(data)) return [];
      return data.map((ev) => ({
        id: ev.id,
        eventType: ev.event_type,
        note: ev.note,
        createdAt: ev.created_at
      }));
    }
    if (!token) return [];
    const { data, error } = await supabase.rpc('get_customer_order_events', {
      p_order_id: orderId,
      p_token: token
    });
    if (error || !Array.isArray(data)) return [];
    return data.map((ev) => ({
      id: ev.id,
      eventType: ev.event_type,
      note: ev.note,
      createdAt: ev.created_at
    }));
  } catch {
    return [];
  }
}

function onPayloadWrapper(onUpdate) {
  return (payload) => {
    const row = payload?.new || payload?.old;
    if (!row || ['staff', 'rider'].includes(String(row.role || '').toLowerCase())) {
      onUpdate?.(payload);
    }
  };
}
