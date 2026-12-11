-- ==============================================================================
-- NISSI SUPER STORES - PRODUCTION SCHEMA ALIGNMENT & SECURITY MIGRATION
-- Aligns profiles, store_settings, product_variants, orders, order_events,
-- subscriptions, utility_transactions, RLS policies, triggers, and RPCs.
-- ==============================================================================

-- 1. Extend profiles with rider/staff status, email, and metadata
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'offline',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_status_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_status_check
      CHECK (status IN ('available', 'online', 'ready', 'idle', 'busy', 'enroute', 'assigned', 'on_trip', 'offline', 'paused', 'break'));
  END IF;
END $$;

-- Update role helpers
CREATE OR REPLACE FUNCTION public.is_staff_user() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') IN ('staff', 'rider'),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_staff_or_management() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT public.is_management_user() OR public.is_staff_user();
$$;

GRANT ALL ON FUNCTION public.is_staff_or_management() TO anon, authenticated, service_role;

-- Update handle_new_user and attach auth.users trigger idempotently
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    phone,
    address,
    role,
    status
  )
  VALUES (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    new.email,
    new.raw_user_meta_data->>'phone',
    new.raw_user_meta_data->>'address',
    coalesce(new.raw_app_meta_data->>'role', 'customer'),
    CASE
      WHEN coalesce(new.raw_app_meta_data->>'role', '') IN ('staff', 'rider') THEN 'available'
      ELSE 'offline'
    END
  )
  ON CONFLICT (id) DO UPDATE SET
    email = coalesce(EXCLUDED.email, public.profiles.email),
    full_name = coalesce(EXCLUDED.full_name, public.profiles.full_name),
    phone = coalesce(EXCLUDED.phone, public.profiles.phone),
    updated_at = now();

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Profiles RLS additions for management & staff visibility
DROP POLICY IF EXISTS "Management can view all profiles" ON public.profiles;
CREATE POLICY "Management can view all profiles"
  ON public.profiles FOR SELECT TO authenticated
  USING (public.is_management_user());

DROP POLICY IF EXISTS "Management can update staff profiles" ON public.profiles;
CREATE POLICY "Management can update staff profiles"
  ON public.profiles FOR UPDATE TO authenticated
  USING (public.is_management_user())
  WITH CHECK (public.is_management_user());

-- 2. Extend store_settings with live store announcement & merchant UPI and ensure default row exists
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS announcement_text text NOT NULL DEFAULT '🌾 Fresh organic harvest arrived! Express delivery available across Jubilee Hills & Banjara Hills.',
  ADD COLUMN IF NOT EXISTS announcement_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS merchant_upi text NOT NULL DEFAULT 'abicharan07@axl';

INSERT INTO public.store_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 3. Extend orders with pincode, customer_access_token, delivered_at, paid_at
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS pincode text DEFAULT '',
  ADD COLUMN IF NOT EXISTS customer_access_token text,
  ADD COLUMN IF NOT EXISTS delivered_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS paid_at timestamp with time zone;

-- 4. Create order_events audit/timeline table (used by rider-management & order tracking)
CREATE TABLE IF NOT EXISTS public.order_events (
  id uuid DEFAULT extensions.gen_random_uuid() NOT NULL PRIMARY KEY,
  order_id text NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  rider_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type text NOT NULL DEFAULT 'status_update',
  note text NOT NULL DEFAULT '',
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS order_events_order_id_idx ON public.order_events (order_id, created_at DESC);

ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Management full access on order_events" ON public.order_events;
CREATE POLICY "Management full access on order_events"
  ON public.order_events FOR ALL TO authenticated
  USING (public.is_management_user())
  WITH CHECK (public.is_management_user());

DROP POLICY IF EXISTS "Staff can read assigned order_events" ON public.order_events;
CREATE POLICY "Staff can read assigned order_events"
  ON public.order_events FOR SELECT TO authenticated
  USING (
    public.is_staff_user() AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_events.order_id
        AND o.assigned_rider_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Staff can insert assigned order_events" ON public.order_events;
CREATE POLICY "Staff can insert assigned order_events"
  ON public.order_events FOR INSERT TO authenticated
  WITH CHECK (
    public.is_staff_user() AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_events.order_id
        AND o.assigned_rider_id = auth.uid()
    )
  );

-- Staff can also claim/view unassigned placed orders? Keep existing assigned policy and allow staff to view unassigned orders if desired,
-- or keep strict assigned_rider_id = auth.uid() and let management assign orders. Let's keep strict assigned policy + allow staff to view active queue if needed.

-- 5. Replace create_secure_order with full validation (store open, holiday, emergency, normal_window, item names, pincode, customer token)
DROP FUNCTION IF EXISTS public.create_secure_order(text, text, text, text, text, jsonb, text);
DROP FUNCTION IF EXISTS public.create_secure_order(text, text, text, text, text, jsonb, text, text);

CREATE OR REPLACE FUNCTION public.create_secure_order(
  p_customer_name text,
  p_phone text,
  p_address text,
  p_delivery_type text,
  p_payment_method text,
  p_items jsonb,
  p_applied_coupon text DEFAULT NULL::text,
  p_pincode text DEFAULT ''::text
) RETURNS public.orders
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_order public.orders;
  v_settings public.store_settings;
  v_item jsonb;
  v_variant_id uuid;
  v_product_id text;
  v_quantity integer;
  v_variant record;

  v_subtotal numeric := 0;
  v_discount_amount numeric := 0;
  v_delivery_fee numeric := 0;
  v_total_amount numeric := 0;

  v_coupon text;
  v_order_id text;
  v_access_token text;
  v_delivery_window text;
  v_clean_pincode text;
  v_formatted_address text;
  v_items jsonb := '[]'::jsonb;
BEGIN
  -- Enforce live store operating settings
  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE id = 1;

  IF FOUND THEN
    IF NOT v_settings.is_store_open OR v_settings.is_holiday_closed THEN
      RAISE EXCEPTION 'Store is currently closed for orders (%).',
        COALESCE(NULLIF(trim(v_settings.holiday_reason), ''), 'Temporary closure');
    END IF;

    IF p_delivery_type = 'Emergency' AND (NOT v_settings.emergency_available OR NOT v_settings.staff_available) THEN
      RAISE EXCEPTION '15-Minute Emergency delivery is currently unavailable. Please choose Normal delivery.';
    END IF;
  END IF;

  -- Validate customer details
  IF NULLIF(trim(p_customer_name), '') IS NULL THEN
    RAISE EXCEPTION 'Customer name is required';
  END IF;

  IF NULLIF(trim(p_phone), '') IS NULL THEN
    RAISE EXCEPTION 'Phone number is required';
  END IF;

  IF NULLIF(trim(p_address), '') IS NULL THEN
    RAISE EXCEPTION 'Delivery address is required';
  END IF;

  -- Validate delivery type
  IF p_delivery_type NOT IN ('Normal', 'Emergency') THEN
    RAISE EXCEPTION 'Invalid delivery type';
  END IF;

  -- Validate payment method
  IF p_payment_method NOT IN (
    'Doorstep UPI Scanner',
    'Card on Delivery (POS Swipe)',
    'Cash on Delivery (COD)'
  ) THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  -- Validate order items
  IF jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item';
  END IF;

  -- Validate variants, stock and calculate authoritative subtotal
  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := NULLIF(v_item->>'productId', '');
    v_variant_id := NULLIF(v_item->>'variantId', '')::uuid;
    v_quantity := (v_item->>'quantity')::integer;

    IF v_product_id IS NULL THEN
      RAISE EXCEPTION 'Product ID is required for every item';
    END IF;

    IF v_variant_id IS NULL THEN
      RAISE EXCEPTION 'Variant ID is required for every item';
    END IF;

    IF v_quantity IS NULL OR v_quantity < 1 THEN
      RAISE EXCEPTION 'Invalid item quantity';
    END IF;

    SELECT
      pv.id,
      pv.product_id,
      pv.unit,
      pv.price,
      pv.mrp,
      pv.stock,
      pv.low_stock_threshold,
      p.name AS product_name,
      p.name_te AS product_name_te,
      p.image_2d AS product_image_2d
    INTO v_variant
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE pv.id = v_variant_id
      AND pv.product_id = v_product_id
      AND pv.is_active = true
    FOR UPDATE OF pv;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product variant is unavailable';
    END IF;

    IF v_variant.stock < v_quantity THEN
      RAISE EXCEPTION
        'Insufficient stock for % (% available)',
        coalesce(v_variant.product_name, v_variant.unit),
        v_variant.stock;
    END IF;

    v_subtotal := v_subtotal + (v_variant.price * v_quantity);

    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'id', v_variant.product_id,
        'productId', v_variant.product_id,
        'variantId', v_variant.id,
        'name', v_variant.product_name,
        'nameTe', coalesce(v_variant.product_name_te, v_variant.product_name),
        'image2D', coalesce(v_variant.product_image_2d, ''),
        'unit', v_variant.unit,
        'price', v_variant.price,
        'mrp', v_variant.mrp,
        'quantity', v_quantity
      )
    );
  END LOOP;

  -- Validate and calculate coupon
  v_coupon := upper(NULLIF(trim(p_applied_coupon), ''));

  IF v_coupon = 'FIRST50' AND v_subtotal >= 199 THEN
    v_discount_amount := LEAST(50, v_subtotal);
  ELSIF v_coupon = 'NISSI10' AND v_subtotal >= 99 THEN
    v_discount_amount := LEAST(ROUND(v_subtotal * 0.10), 100);
  ELSIF v_coupon = 'UGADI20' AND v_subtotal >= 149 THEN
    v_discount_amount := LEAST(30, v_subtotal);
  ELSIF v_coupon IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid or unavailable coupon code';
  END IF;

  -- Delivery-fee rule
  IF v_subtotal > 0 AND v_subtotal < 199 THEN
    v_delivery_fee := 10;
  ELSE
    v_delivery_fee := 0;
  END IF;

  v_total_amount := GREATEST(0, v_subtotal - v_discount_amount) + v_delivery_fee;

  -- Server-side order ID & tracking token
  v_order_id := 'ORD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  v_access_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  v_clean_pincode := coalesce(trim(p_pincode), '');
  v_formatted_address := CASE
    WHEN v_clean_pincode <> '' AND position(v_clean_pincode IN trim(p_address)) = 0
      THEN trim(p_address) || ' - ' || v_clean_pincode
    ELSE trim(p_address)
  END;

  v_delivery_window := CASE
    WHEN p_delivery_type = 'Emergency' THEN 'Within 15 Mins'
    ELSE coalesce(NULLIF(trim(v_settings.normal_window), ''), '2:15 PM – 5:15 PM')
  END;

  -- Atomically deduct variant stock & keep base product stock synced when single/matching unit
  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := NULLIF(v_item->>'productId', '');
    v_variant_id := NULLIF(v_item->>'variantId', '')::uuid;
    v_quantity := (v_item->>'quantity')::integer;

    UPDATE public.product_variants
    SET
      stock = stock - v_quantity,
      updated_at = now()
    WHERE id = v_variant_id
      AND stock >= v_quantity;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Stock changed while placing the order. Please try again.';
    END IF;

    UPDATE public.products p
    SET stock = GREATEST(
      0,
      coalesce((
        SELECT pv.stock
        FROM public.product_variants pv
        WHERE pv.product_id = p.id
          AND pv.unit = p.unit
          AND pv.is_active = true
        LIMIT 1
      ), (
        SELECT coalesce(MAX(pv.stock), 0)
        FROM public.product_variants pv
        WHERE pv.product_id = p.id
          AND pv.is_active = true
      ))
    )
    WHERE p.id = v_product_id;
  END LOOP;

  INSERT INTO public.orders (
    id,
    customer_name,
    phone,
    address,
    pincode,
    items,
    subtotal,
    discount_amount,
    applied_coupon,
    delivery_fee,
    total_amount,
    delivery_type,
    status,
    delivery_window,
    is_emergency,
    payment_method,
    payment_status,
    upi_id,
    utr,
    payment_proof,
    assigned_rider,
    customer_access_token,
    created_at,
    updated_at
  )
  VALUES (
    v_order_id,
    trim(p_customer_name),
    trim(p_phone),
    v_formatted_address,
    v_clean_pincode,
    v_items,
    v_subtotal,
    v_discount_amount,
    CASE WHEN v_coupon IS NULL THEN NULL ELSE v_coupon END,
    v_delivery_fee,
    v_total_amount,
    p_delivery_type,
    'Placed',
    v_delivery_window,
    p_delivery_type = 'Emergency',
    p_payment_method,
    'Unpaid (Collect at Doorstep)',
    coalesce(NULLIF(trim(v_settings.merchant_upi), ''), 'abicharan07@axl'),
    '',
    NULL,
    NULL,
    v_access_token,
    now(),
    now()
  )
  RETURNING * INTO v_order;

  INSERT INTO public.order_events (order_id, event_type, note)
  VALUES (v_order_id, 'order_placed', 'Order placed by customer');

  RETURN v_order;
END;
$$;

GRANT ALL ON FUNCTION public.create_secure_order(text, text, text, text, text, jsonb, text, text) TO anon, authenticated, service_role;

-- 6. Customer Order Tracking & Safe Cancellation RPCs (scoped strictly by per-order secret token)
CREATE OR REPLACE FUNCTION public.get_customer_orders(p_order_tokens jsonb)
RETURNS SETOF public.orders
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT o.*
  FROM public.orders o
  JOIN jsonb_to_recordset(coalesce(p_order_tokens, '[]'::jsonb)) AS req(id text, token text)
    ON o.id = req.id
   AND o.customer_access_token IS NOT NULL
   AND o.customer_access_token = req.token
  ORDER BY o.created_at DESC;
$$;

GRANT ALL ON FUNCTION public.get_customer_orders(jsonb) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cancel_customer_order(p_order_id text, p_token text)
RETURNS public.orders
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_order public.orders;
  v_item jsonb;
  v_variant_id uuid;
  v_product_id text;
  v_quantity integer;
BEGIN
  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND customer_access_token IS NOT NULL
    AND customer_access_token = p_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or unauthorized';
  END IF;

  IF v_order.status NOT IN ('Placed', 'Confirmed', 'Preparing') THEN
    RAISE EXCEPTION 'Order can no longer be cancelled once packed or dispatched';
  END IF;

  -- Restore variant stock
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
  LOOP
    v_variant_id := NULLIF(v_item->>'variantId', '')::uuid;
    v_product_id := NULLIF(v_item->>'productId', '');
    v_quantity := coalesce((v_item->>'quantity')::integer, 0);

    IF v_variant_id IS NOT NULL AND v_quantity > 0 THEN
      UPDATE public.product_variants
      SET stock = stock + v_quantity, updated_at = now()
      WHERE id = v_variant_id;

      IF v_product_id IS NOT NULL THEN
        UPDATE public.products p
        SET stock = GREATEST(
          0,
          coalesce((
            SELECT pv.stock FROM public.product_variants pv
            WHERE pv.product_id = p.id AND pv.unit = p.unit AND pv.is_active = true
            LIMIT 1
          ), p.stock + v_quantity)
        )
        WHERE p.id = v_product_id;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.orders
  SET status = 'Cancelled', updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.order_events (order_id, event_type, note)
  VALUES (p_order_id, 'order_cancelled', 'Cancelled by customer');

  RETURN v_order;
END;
$$;

GRANT ALL ON FUNCTION public.cancel_customer_order(text, text) TO anon, authenticated, service_role;

-- 7. Morning Subscriptions table & scoped RPCs
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id text NOT NULL PRIMARY KEY,
  customer_name text NOT NULL DEFAULT 'Valued Customer',
  phone text NOT NULL DEFAULT '',
  product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  product_name_te text,
  unit text NOT NULL DEFAULT '500 ml Pouch',
  price numeric NOT NULL DEFAULT 0,
  quantity integer NOT NULL DEFAULT 1,
  frequency text NOT NULL DEFAULT 'Daily',
  delivery_time text NOT NULL DEFAULT '06:30 AM',
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Paused')),
  address text NOT NULL DEFAULT 'Doorstep Delivery',
  next_delivery text NOT NULL DEFAULT 'Tomorrow, 6:30 AM',
  customer_access_token text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Management full access on subscriptions" ON public.subscriptions;
CREATE POLICY "Management full access on subscriptions"
  ON public.subscriptions FOR ALL TO authenticated
  USING (public.is_management_user())
  WITH CHECK (public.is_management_user());

CREATE OR REPLACE FUNCTION public.create_customer_subscription(
  p_id text,
  p_customer_name text,
  p_phone text,
  p_product_id text,
  p_product_name text,
  p_product_name_te text,
  p_unit text,
  p_price numeric,
  p_quantity integer,
  p_frequency text,
  p_delivery_time text,
  p_address text,
  p_next_delivery text,
  p_token text
) RETURNS public.subscriptions
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_sub public.subscriptions;
BEGIN
  INSERT INTO public.subscriptions (
    id, customer_name, phone, product_id, product_name, product_name_te,
    unit, price, quantity, frequency, delivery_time, status, address,
    next_delivery, customer_access_token
  )
  VALUES (
    p_id, coalesce(NULLIF(trim(p_customer_name), ''), 'Valued Customer'),
    coalesce(trim(p_phone), ''), p_product_id, p_product_name, p_product_name_te,
    coalesce(NULLIF(trim(p_unit), ''), '1 Unit'), greatest(0, coalesce(p_price, 0)),
    greatest(1, coalesce(p_quantity, 1)), coalesce(NULLIF(trim(p_frequency), ''), 'Daily'),
    coalesce(NULLIF(trim(p_delivery_time), ''), '06:30 AM'), 'Active',
    coalesce(NULLIF(trim(p_address), ''), 'Doorstep Delivery'),
    coalesce(NULLIF(trim(p_next_delivery), ''), 'Tomorrow, 6:30 AM'),
    p_token
  )
  ON CONFLICT (id) DO UPDATE SET
    status = EXCLUDED.status,
    quantity = EXCLUDED.quantity,
    frequency = EXCLUDED.frequency,
    address = EXCLUDED.address,
    next_delivery = EXCLUDED.next_delivery,
    updated_at = now()
  WHERE public.subscriptions.customer_access_token = p_token
  RETURNING * INTO v_sub;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized or conflicting subscription update';
  END IF;

  RETURN v_sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_customer_subscriptions(p_tokens text[])
RETURNS SETOF public.subscriptions
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT *
  FROM public.subscriptions
  WHERE customer_access_token = ANY(coalesce(p_tokens, ARRAY[]::text[]))
  ORDER BY created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.update_customer_subscription_status(p_id text, p_token text, p_status text)
RETURNS public.subscriptions
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_sub public.subscriptions;
BEGIN
  IF p_status NOT IN ('Active', 'Paused') THEN
    RAISE EXCEPTION 'Invalid subscription status';
  END IF;

  UPDATE public.subscriptions
  SET status = p_status, updated_at = now()
  WHERE id = p_id AND customer_access_token = p_token
  RETURNING * INTO v_sub;

  RETURN v_sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_customer_subscription(p_id text, p_token text)
RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM public.subscriptions
  WHERE id = p_id AND customer_access_token = p_token;
  RETURN FOUND;
END;
$$;

GRANT ALL ON FUNCTION public.create_customer_subscription(text, text, text, text, text, text, text, numeric, integer, text, text, text, text, text) TO anon, authenticated, service_role;
GRANT ALL ON FUNCTION public.get_customer_subscriptions(text[]) TO anon, authenticated, service_role;
GRANT ALL ON FUNCTION public.update_customer_subscription_status(text, text, text) TO anon, authenticated, service_role;
GRANT ALL ON FUNCTION public.delete_customer_subscription(text, text) TO anon, authenticated, service_role;

-- 8. Utility Bill & Recharge Store-Desk Requests table & RPCs
CREATE TABLE IF NOT EXISTS public.utility_transactions (
  id text NOT NULL PRIMARY KEY,
  service_type text NOT NULL CHECK (service_type IN ('electricity', 'dth', 'mobile')),
  provider text NOT NULL,
  account_number text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  customer_name text NOT NULL DEFAULT '',
  customer_phone text DEFAULT '',
  status text NOT NULL DEFAULT 'Submitted',
  reference_id text NOT NULL,
  customer_access_token text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.utility_transactions
  ADD COLUMN IF NOT EXISTS customer_name text NOT NULL DEFAULT '';

ALTER TABLE public.utility_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Management full access on utility_transactions" ON public.utility_transactions;
CREATE POLICY "Management full access on utility_transactions"
  ON public.utility_transactions FOR ALL TO authenticated
  USING (public.is_management_user())
  WITH CHECK (public.is_management_user());

DROP FUNCTION IF EXISTS public.create_utility_transaction(text, text, text, numeric, text, text);
DROP FUNCTION IF EXISTS public.create_utility_transaction(text, text, text, numeric, text, text, text);

CREATE OR REPLACE FUNCTION public.create_utility_transaction(
  p_service_type text,
  p_provider text,
  p_account_number text,
  p_amount numeric,
  p_customer_phone text,
  p_token text,
  p_customer_name text DEFAULT ''::text
) RETURNS public.utility_transactions
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_txn public.utility_transactions;
  v_ref text;
BEGIN
  IF p_service_type NOT IN ('electricity', 'dth', 'mobile') THEN
    RAISE EXCEPTION 'Invalid utility service type';
  END IF;
  IF NULLIF(trim(p_account_number), '') IS NULL THEN
    RAISE EXCEPTION 'Consumer/subscriber/mobile number is required';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero';
  END IF;

  v_ref := 'UTIL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.utility_transactions (
    id, service_type, provider, account_number, amount,
    customer_name, customer_phone, status, reference_id, customer_access_token
  )
  VALUES (
    v_ref, p_service_type, trim(p_provider), trim(p_account_number),
    p_amount, coalesce(NULLIF(trim(p_customer_name), ''), 'Customer'),
    coalesce(trim(p_customer_phone), ''), 'Submitted', v_ref, p_token
  )
  RETURNING * INTO v_txn;

  RETURN v_txn;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_customer_utility_transactions(p_token text)
RETURNS SETOF public.utility_transactions
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT *
  FROM public.utility_transactions
  WHERE customer_access_token = p_token
  ORDER BY created_at DESC;
$$;

GRANT ALL ON FUNCTION public.create_utility_transaction(text, text, text, numeric, text, text, text) TO anon, authenticated, service_role;
GRANT ALL ON FUNCTION public.get_customer_utility_transactions(text) TO anon, authenticated, service_role;

-- Admin / staff order status update RPC (logs order_events and restores variant stock when cancelling)
CREATE OR REPLACE FUNCTION public.admin_update_order_status(
  p_order_id text,
  p_status text,
  p_note text DEFAULT ''::text
) RETURNS public.orders
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_order public.orders;
  v_item jsonb;
  v_variant_id uuid;
  v_product_id text;
  v_quantity integer;
  v_now timestamp with time zone := now();
BEGIN
  IF NOT public.is_staff_or_management() THEN
    RAISE EXCEPTION 'Forbidden: management or staff role required';
  END IF;

  IF p_status NOT IN ('Placed', 'Confirmed', 'Preparing', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled') THEN
    RAISE EXCEPTION 'Invalid order status';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF NOT public.is_management_user() AND v_order.assigned_rider_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Forbidden: order is not assigned to you';
  END IF;

  -- Restore stock when cancelling OR re-deduct stock when restoring a cancelled order
  IF p_status = 'Cancelled' AND v_order.status <> 'Cancelled' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
    LOOP
      v_variant_id := NULLIF(v_item->>'variantId', '')::uuid;
      v_product_id := NULLIF(v_item->>'productId', '');
      v_quantity := coalesce((v_item->>'quantity')::integer, 0);

      IF v_variant_id IS NOT NULL AND v_quantity > 0 THEN
        UPDATE public.product_variants
        SET stock = stock + v_quantity, updated_at = v_now
        WHERE id = v_variant_id;

        IF v_product_id IS NOT NULL THEN
          UPDATE public.products p
          SET stock = GREATEST(
            0,
            coalesce((
              SELECT pv.stock FROM public.product_variants pv
              WHERE pv.product_id = p.id AND pv.unit = p.unit AND pv.is_active = true
              LIMIT 1
            ), p.stock + v_quantity)
          )
          WHERE p.id = v_product_id;
        END IF;
      END IF;
    END LOOP;
  ELSIF v_order.status = 'Cancelled' AND p_status <> 'Cancelled' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
    LOOP
      v_variant_id := NULLIF(v_item->>'variantId', '')::uuid;
      v_product_id := NULLIF(v_item->>'productId', '');
      v_quantity := coalesce((v_item->>'quantity')::integer, 0);

      IF v_variant_id IS NOT NULL AND v_quantity > 0 THEN
        UPDATE public.product_variants
        SET stock = stock - v_quantity, updated_at = v_now
        WHERE id = v_variant_id AND stock >= v_quantity;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Insufficient stock to restore cancelled order';
        END IF;

        IF v_product_id IS NOT NULL THEN
          UPDATE public.products p
          SET stock = GREATEST(
            0,
            coalesce((
              SELECT pv.stock FROM public.product_variants pv
              WHERE pv.product_id = p.id AND pv.unit = p.unit AND pv.is_active = true
              LIMIT 1
            ), GREATEST(0, p.stock - v_quantity))
          )
          WHERE p.id = v_product_id;
        END IF;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.orders
  SET
    status = p_status,
    delivered_at = CASE WHEN p_status = 'Delivered' THEN coalesce(delivered_at, v_now) ELSE delivered_at END,
    updated_at = v_now
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.order_events (order_id, rider_id, event_type, note, created_at)
  VALUES (
    p_order_id,
    coalesce(v_order.assigned_rider_id, auth.uid()),
    CASE WHEN p_status = 'Cancelled' THEN 'order_cancelled' ELSE 'status_update' END,
    coalesce(NULLIF(trim(p_note), ''), 'Status updated to ' || p_status),
    v_now
  );

  RETURN v_order;
END;
$$;

GRANT ALL ON FUNCTION public.admin_update_order_status(text, text, text) TO authenticated, service_role;

-- 9. Ensure Realtime publication covers products, product_variants, store_settings, and orders safely
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.product_variants;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.store_settings;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.subscriptions;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.utility_transactions;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;
