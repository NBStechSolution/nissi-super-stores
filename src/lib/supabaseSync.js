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
    utr: row.utr || '',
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
        imageBg: row.image_bg || row.imageBg || '#F5F5F0'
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
      .select('id, product_id, unit, price, mrp, stock, low_stock_threshold, is_active')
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
      image_bg: product.imageBg || '#F5F5F0'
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
              lowStockThreshold: row.low_stock_threshold
            }
          ];

    const variantRows = variantsToSync.map((v) => ({
      product_id: productId,
      unit: String(v.unit || row.unit).trim(),
      price: Math.max(0, Number(v.price ?? row.price) || 0),
      mrp: Math.max(0, Number(v.mrp ?? v.price ?? row.mrp) || 0),
      stock: Math.max(0, Number(v.stock ?? row.stock) || 0),
      low_stock_threshold: Math.max(0, Number(v.lowStockThreshold ?? row.low_stock_threshold) || 5),
      is_active: true,
      updated_at: new Date().toISOString()
    }));

    const { data: savedVariants, error: varError } = await supabase
      .from('product_variants')
      .upsert(variantRows, { onConflict: 'product_id,unit' })
      .select('id, product_id, unit, price, mrp, stock, low_stock_threshold, is_active');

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
      p_pincode: pincode || ''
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
  if (!isSupabaseConfigured || !supabase) return false;
  try {
    const { error: rpcError } = await supabase.rpc('admin_update_order_status', {
      p_order_id: orderId,
      p_status: status,
      p_note: `Status updated to ${status}`
    });
    if (!rpcError) return true;

    const nowIso = new Date().toISOString();
    const payload = { status, updated_at: nowIso };
    if (status === 'Delivered') {
      payload.delivered_at = nowIso;
    }

    const { error } = await supabase
      .from('orders')
      .update(payload)
      .eq('id', orderId);

    if (error) {
      console.warn('Supabase updateOrderStatus error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Supabase updateOrderStatus exception:', err);
    return false;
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
  if (!isSupabaseConfigured || !supabase) return () => {};
  try {
    const channel = supabase
      .channel('public:store_settings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, (payload) => {
        if (onUpdate && payload?.new) onUpdate(payload.new);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch {
    return () => {};
  }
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

export async function assignOrderToRiderInSupabase(orderId, rider) {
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
    const { data, error } = await supabase
      .from('orders')
      .update({
        assigned_rider_id: rider.id,
        assigned_rider: riderLabel,
        updated_at: new Date().toISOString()
      })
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
  customerPhone,
  token
}) {
  if (!isSupabaseConfigured || !supabase || !token) return null;
  try {
    const { data, error } = await supabase.rpc('create_utility_transaction', {
      p_service_type: serviceType,
      p_provider: provider,
      p_account_number: accountNumber,
      p_amount: Number(amount),
      p_customer_phone: customerPhone || '',
      p_token: token
    });
    if (error) return null;
    return data;
  } catch {
    return null;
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

/**
 * Subscribe to realtime order updates
 */
export function subscribeToOrders(onUpdate) {
  if (!isSupabaseConfigured || !supabase) return () => {};
  try {
    const channel = supabase
      .channel('public:orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload) => {
        if (onUpdate) onUpdate(payload);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch (err) {
    console.warn('Supabase realtime subscription failed:', err);
    return () => {};
  }
}

/**
 * Subscribe to realtime product updates (inserts, updates, deletes)
 */
export function subscribeToProducts(onUpdate) {
  if (!isSupabaseConfigured || !supabase) return () => {};
  try {
    const channel = supabase
      .channel('public:products')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, (payload) => {
        if (onUpdate) onUpdate(payload);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch (err) {
    console.warn('Supabase realtime products subscription failed:', err);
    return () => {};
  }
}

/**
 * Subscribe to realtime product_variants updates
 */
export function subscribeToProductVariants(onUpdate) {
  if (!isSupabaseConfigured || !supabase) return () => {};
  try {
    const channel = supabase
      .channel('public:product_variants')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'product_variants' }, (payload) => {
        if (onUpdate) onUpdate(payload);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch {
    return () => {};
  }
}
