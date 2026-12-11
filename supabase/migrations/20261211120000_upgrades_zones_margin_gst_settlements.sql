-- ==============================================================================
-- NISSI SUPER STORES - PHASE 2 UPGRADES MIGRATION
-- Delivery Zones, Margin/GST Accounting, Prepaid UPI UTR Proof,
-- Morning Pass Skip Dates, Stock Restock Alerts, Rider COD Settlements,
-- and Supabase Storage Bucket (product-images).
-- ==============================================================================

-- 1. Delivery Zones (PIN-level serviceability, dynamic fees & Emergency toggle)
CREATE TABLE IF NOT EXISTS public.delivery_zones (
  pincode text NOT NULL PRIMARY KEY,
  area_name text NOT NULL,
  delivery_fee numeric NOT NULL DEFAULT 10 CHECK (delivery_fee >= 0),
  free_delivery_min numeric NOT NULL DEFAULT 199 CHECK (free_delivery_min >= 0),
  emergency_enabled boolean NOT NULL DEFAULT true,
  estimated_mins integer NOT NULL DEFAULT 15 CHECK (estimated_mins >= 5),
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.delivery_zones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view delivery zones" ON public.delivery_zones;
CREATE POLICY "Public can view delivery zones"
  ON public.delivery_zones FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Management full access on delivery_zones" ON public.delivery_zones;
CREATE POLICY "Management full access on delivery_zones"
  ON public.delivery_zones FOR ALL TO authenticated
  USING (public.is_management_user())
  WITH CHECK (public.is_management_user());

GRANT ALL ON TABLE public.delivery_zones TO anon, authenticated, service_role;

INSERT INTO public.delivery_zones (pincode, area_name, delivery_fee, free_delivery_min, emergency_enabled, estimated_mins, is_active)
VALUES
  ('500033', 'Jubilee Hills', 10, 199, true, 15, true),
  ('500034', 'Banjara Hills', 10, 199, true, 15, true),
  ('500081', 'Madhapur / HITEC City', 15, 249, true, 20, true),
  ('500032', 'Gachibowli', 15, 249, false, 30, true),
  ('500003', 'Secunderabad', 15, 249, false, 30, true)
ON CONFLICT (pincode) DO NOTHING;

-- 2. Store Settings upgrade flag for optional strict PIN enforcement
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS enforce_delivery_zones boolean NOT NULL DEFAULT false;

-- 3. Product Margin & GST Metadata
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cost_price numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_rate numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS hsn_code text NOT NULL DEFAULT '';

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS cost_price numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_rate numeric NOT NULL DEFAULT 0;

UPDATE public.products
SET
  cost_price = CASE WHEN cost_price = 0 AND price > 0 THEN ROUND(price * 0.84, 2) ELSE cost_price END,
  gst_rate = CASE
    WHEN gst_rate = 0 AND category = 'drinks' THEN 18
    WHEN gst_rate = 0 AND category IN ('snacks', 'icecreams') THEN 12
    WHEN gst_rate = 0 AND (id IN ('prod-4', 'prod-6', 'prod-8', 'prod-9', 'prod-10')) THEN 5
    ELSE gst_rate
  END,
  hsn_code = CASE
    WHEN hsn_code = '' AND category = 'grocery' AND id = 'prod-1' THEN '1006'
    WHEN hsn_code = '' AND category = 'grocery' AND id = 'prod-2' THEN '0713'
    WHEN hsn_code = '' AND category = 'grocery' AND id = 'prod-6' THEN '0904'
    WHEN hsn_code = '' AND category = 'milk' AND id = 'prod-3' THEN '0401'
    WHEN hsn_code = '' AND id IN ('prod-4', 'prod-10') THEN '0405'
    WHEN hsn_code = '' AND category = 'snacks' THEN '2106'
    WHEN hsn_code = '' AND category = 'drinks' THEN '2202'
    WHEN hsn_code = '' AND category = 'icecreams' THEN '2105'
    WHEN hsn_code = '' AND category = 'pickles' THEN '2001'
    WHEN hsn_code = '' AND category = 'pooja' THEN '3307'
    ELSE hsn_code
  END
WHERE category <> 'utilities';

-- 4. Subscriptions Skip Dates & Daily Dispatch Tracking
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS skipped_dates text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS last_dispatched_date text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.toggle_subscription_skip_date(
  p_id text,
  p_token text,
  p_date text
) RETURNS public.subscriptions
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_sub public.subscriptions;
BEGIN
  IF NULLIF(trim(p_date), '') IS NULL THEN
    RAISE EXCEPTION 'Valid date string (YYYY-MM-DD) is required';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE id = p_id AND customer_access_token = p_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found or unauthorized';
  END IF;

  IF trim(p_date) = ANY(coalesce(v_sub.skipped_dates, ARRAY[]::text[])) THEN
    UPDATE public.subscriptions
    SET skipped_dates = array_remove(coalesce(skipped_dates, ARRAY[]::text[]), trim(p_date)),
        updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_sub;
  ELSE
    UPDATE public.subscriptions
    SET skipped_dates = array_append(coalesce(skipped_dates, ARRAY[]::text[]), trim(p_date)),
        updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_sub;
  END IF;

  RETURN v_sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_mark_subscriptions_dispatched(
  p_sub_ids text[],
  p_date text
) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_count integer;
BEGIN
  IF NOT public.is_management_user() THEN
    RAISE EXCEPTION 'Forbidden: management role required';
  END IF;

  UPDATE public.subscriptions
  SET last_dispatched_date = trim(p_date),
      updated_at = now()
  WHERE id = ANY(coalesce(p_sub_ids, ARRAY[]::text[]));

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT ALL ON FUNCTION public.toggle_subscription_skip_date(text, text, text) TO anon, authenticated, service_role;
GRANT ALL ON FUNCTION public.admin_mark_subscriptions_dispatched(text[], text) TO authenticated, service_role;

-- 5. Orders Extensions (Prepaid UTR proof, GST tax amount & Rider Cash Settlement batch)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_utr text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gst_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS settlement_batch_id text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS settled_at timestamp with time zone DEFAULT NULL;

DROP FUNCTION IF EXISTS public.create_secure_order(text, text, text, text, text, jsonb, text, text);
DROP FUNCTION IF EXISTS public.create_secure_order(text, text, text, text, text, jsonb, text, text, text);

CREATE OR REPLACE FUNCTION public.create_secure_order(
  p_customer_name text,
  p_phone text,
  p_address text,
  p_delivery_type text,
  p_payment_method text,
  p_items jsonb,
  p_applied_coupon text DEFAULT NULL::text,
  p_pincode text DEFAULT ''::text,
  p_upi_ref text DEFAULT ''::text
) RETURNS public.orders
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_order public.orders;
  v_settings public.store_settings;
  v_zone public.delivery_zones;
  v_item jsonb;
  v_variant_id uuid;
  v_product_id text;
  v_quantity integer;
  v_variant record;

  v_subtotal numeric := 0;
  v_gst_amount numeric := 0;
  v_discount_amount numeric := 0;
  v_delivery_fee numeric := 0;
  v_free_min numeric := 199;
  v_zone_fee numeric := 10;
  v_total_amount numeric := 0;

  v_coupon text;
  v_order_id text;
  v_access_token text;
  v_delivery_window text;
  v_clean_pincode text;
  v_clean_upi_ref text;
  v_payment_status text;
  v_formatted_address text;
  v_items jsonb := '[]'::jsonb;
  v_eff_gst numeric := 0;
  v_eff_cost numeric := 0;
BEGIN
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

  IF NULLIF(trim(p_customer_name), '') IS NULL THEN
    RAISE EXCEPTION 'Customer name is required';
  END IF;

  IF NULLIF(trim(p_phone), '') IS NULL THEN
    RAISE EXCEPTION 'Phone number is required';
  END IF;

  IF NULLIF(trim(p_address), '') IS NULL THEN
    RAISE EXCEPTION 'Delivery address is required';
  END IF;

  IF p_delivery_type NOT IN ('Normal', 'Emergency') THEN
    RAISE EXCEPTION 'Invalid delivery type';
  END IF;

  IF p_payment_method NOT IN (
    'Doorstep UPI Scanner',
    'Prepaid UPI (QR + UTR)',
    'Card on Delivery (POS Swipe)',
    'Cash on Delivery (COD)'
  ) THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  v_clean_upi_ref := coalesce(trim(p_upi_ref), '');
  IF p_payment_method = 'Prepaid UPI (QR + UTR)' THEN
    IF length(v_clean_upi_ref) < 6 THEN
      RAISE EXCEPTION 'Please provide a valid UPI transaction reference / UTR (at least 6 characters)';
    END IF;
    v_payment_status := 'Payment Verification Pending';
  ELSE
    v_payment_status := 'Unpaid (Collect at Doorstep)';
  END IF;

  v_clean_pincode := coalesce(trim(p_pincode), '');
  IF v_clean_pincode <> '' THEN
    SELECT * INTO v_zone
    FROM public.delivery_zones
    WHERE pincode = v_clean_pincode AND is_active = true;

    IF FOUND THEN
      v_free_min := coalesce(v_zone.free_delivery_min, 199);
      v_zone_fee := coalesce(v_zone.delivery_fee, 10);
      IF p_delivery_type = 'Emergency' AND NOT v_zone.emergency_enabled THEN
        RAISE EXCEPTION '15-Minute Emergency delivery is not enabled for % (%). Please choose Normal delivery.',
          v_zone.area_name, v_clean_pincode;
      END IF;
    ELSIF coalesce(v_settings.enforce_delivery_zones, false) THEN
      RAISE EXCEPTION 'Sorry, delivery is currently restricted to approved service zones (% is outside service area).',
        v_clean_pincode;
    END IF;
  ELSIF coalesce(v_settings.enforce_delivery_zones, false) THEN
    RAISE EXCEPTION 'Please provide a valid 6-digit serviceable PIN code';
  END IF;

  IF jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item';
  END IF;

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
      pv.cost_price AS var_cost_price,
      pv.gst_rate AS var_gst_rate,
      p.name AS product_name,
      p.name_te AS product_name_te,
      p.image_2d AS product_image_2d,
      p.cost_price AS prod_cost_price,
      p.gst_rate AS prod_gst_rate,
      p.hsn_code AS prod_hsn_code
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

    v_eff_gst := coalesce(NULLIF(v_variant.var_gst_rate, 0), v_variant.prod_gst_rate, 0);
    v_eff_cost := coalesce(NULLIF(v_variant.var_cost_price, 0), NULLIF(v_variant.prod_cost_price, 0), ROUND(v_variant.price * 0.84, 2));

    v_subtotal := v_subtotal + (v_variant.price * v_quantity);
    IF v_eff_gst > 0 THEN
      v_gst_amount := v_gst_amount + ROUND(((v_variant.price * v_quantity) * v_eff_gst) / (100 + v_eff_gst), 2);
    END IF;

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
        'costPrice', v_eff_cost,
        'gstRate', v_eff_gst,
        'hsnCode', coalesce(v_variant.prod_hsn_code, ''),
        'quantity', v_quantity
      )
    );
  END LOOP;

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

  IF v_subtotal > 0 AND v_subtotal < v_free_min THEN
    v_delivery_fee := v_zone_fee;
  ELSE
    v_delivery_fee := 0;
  END IF;

  v_total_amount := GREATEST(0, v_subtotal - v_discount_amount) + v_delivery_fee;
  v_order_id := 'ORD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  v_access_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  v_formatted_address := CASE
    WHEN v_clean_pincode <> '' AND position(v_clean_pincode IN trim(p_address)) = 0
      THEN trim(p_address) || ' - ' || v_clean_pincode
    ELSE trim(p_address)
  END;

  v_delivery_window := CASE
    WHEN p_delivery_type = 'Emergency' THEN 'Within ' || coalesce(v_zone.estimated_mins, 15)::text || ' Mins'
    ELSE coalesce(NULLIF(trim(v_settings.normal_window), ''), '2:15 PM – 5:15 PM')
  END;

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
    gst_amount,
    total_amount,
    delivery_type,
    status,
    delivery_window,
    is_emergency,
    payment_method,
    payment_status,
    upi_id,
    utr,
    customer_utr,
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
    ROUND(v_gst_amount, 2),
    v_total_amount,
    p_delivery_type,
    'Placed',
    v_delivery_window,
    p_delivery_type = 'Emergency',
    p_payment_method,
    v_payment_status,
    coalesce(NULLIF(trim(v_settings.merchant_upi), ''), 'abicharan07@axl'),
    v_clean_upi_ref,
    v_clean_upi_ref,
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

GRANT ALL ON FUNCTION public.create_secure_order(text, text, text, text, text, jsonb, text, text, text) TO anon, authenticated, service_role;

-- 6. Out-of-Stock Restock Alerts
CREATE TABLE IF NOT EXISTS public.stock_alerts (
  id uuid DEFAULT extensions.gen_random_uuid() NOT NULL PRIMARY KEY,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  phone text NOT NULL DEFAULT '',
  customer_access_token text NOT NULL,
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Notified')),
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  UNIQUE (product_id, customer_access_token)
);

ALTER TABLE public.stock_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Management full access on stock_alerts" ON public.stock_alerts;
CREATE POLICY "Management full access on stock_alerts"
  ON public.stock_alerts FOR ALL TO authenticated
  USING (public.is_management_user())
  WITH CHECK (public.is_management_user());

CREATE OR REPLACE FUNCTION public.register_stock_alert(
  p_product_id text,
  p_phone text,
  p_token text
) RETURNS public.stock_alerts
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
DECLARE
  v_alert public.stock_alerts;
BEGIN
  INSERT INTO public.stock_alerts (product_id, phone, customer_access_token, status)
  VALUES (p_product_id, coalesce(trim(p_phone), ''), p_token, 'Active')
  ON CONFLICT (product_id, customer_access_token) DO UPDATE SET
    phone = coalesce(NULLIF(trim(EXCLUDED.phone), ''), public.stock_alerts.phone),
    status = 'Active'
  RETURNING * INTO v_alert;

  RETURN v_alert;
END;
$$;

GRANT ALL ON FUNCTION public.register_stock_alert(text, text, text) TO anon, authenticated, service_role;

-- 7. Rider Shift Cash / UPI Settlements
CREATE TABLE IF NOT EXISTS public.rider_settlements (
  id text NOT NULL PRIMARY KEY,
  rider_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  rider_name text NOT NULL DEFAULT '',
  cash_amount numeric NOT NULL DEFAULT 0,
  upi_amount numeric NOT NULL DEFAULT 0,
  card_amount numeric NOT NULL DEFAULT 0,
  order_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  notes text NOT NULL DEFAULT '',
  settled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.rider_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Management full access on rider_settlements" ON public.rider_settlements;
CREATE POLICY "Management full access on rider_settlements"
  ON public.rider_settlements FOR ALL TO authenticated
  USING (public.is_management_user())
  WITH CHECK (public.is_management_user());

DROP POLICY IF EXISTS "Staff can view own rider_settlements" ON public.rider_settlements;
CREATE POLICY "Staff can view own rider_settlements"
  ON public.rider_settlements FOR SELECT TO authenticated
  USING (public.is_staff_user() AND rider_id = auth.uid());

CREATE OR REPLACE FUNCTION public.admin_settle_rider_orders(
  p_rider_id uuid,
  p_rider_name text,
  p_order_ids text[],
  p_cash_amount numeric,
  p_upi_amount numeric,
  p_card_amount numeric,
  p_notes text DEFAULT ''::text
) RETURNS public.rider_settlements
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_batch_id text;
  v_settlement public.rider_settlements;
  v_now timestamp with time zone := now();
BEGIN
  IF NOT public.is_management_user() THEN
    RAISE EXCEPTION 'Forbidden: management role required';
  END IF;

  v_batch_id := 'SET-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.rider_settlements (
    id, rider_id, rider_name, cash_amount, upi_amount, card_amount, order_ids, notes, settled_by, created_at
  )
  VALUES (
    v_batch_id,
    p_rider_id,
    coalesce(NULLIF(trim(p_rider_name), ''), 'Delivery Partner'),
    coalesce(p_cash_amount, 0),
    coalesce(p_upi_amount, 0),
    coalesce(p_card_amount, 0),
    coalesce(p_order_ids, ARRAY[]::text[]),
    coalesce(trim(p_notes), ''),
    auth.uid(),
    v_now
  )
  RETURNING * INTO v_settlement;

  UPDATE public.orders
  SET settlement_batch_id = v_batch_id,
      settled_at = v_now,
      updated_at = v_now
  WHERE id = ANY(coalesce(p_order_ids, ARRAY[]::text[]));

  RETURN v_settlement;
END;
$$;

GRANT ALL ON FUNCTION public.admin_settle_rider_orders(uuid, text, text[], numeric, numeric, numeric, text) TO authenticated, service_role;

-- 8. Public Product Image Storage Bucket ('product-images')
INSERT INTO storage.buckets (id, name, public)
VALUES ('product-images', 'product-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read product images" ON storage.objects;
CREATE POLICY "Public read product images"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "Management upload product images" ON storage.objects;
CREATE POLICY "Management upload product images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.is_management_user());

DROP POLICY IF EXISTS "Management update product images" ON storage.objects;
CREATE POLICY "Management update product images"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_management_user());

DROP POLICY IF EXISTS "Management delete product images" ON storage.objects;
CREATE POLICY "Management delete product images"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_management_user());

-- 9. Realtime publication additions
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_zones;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.stock_alerts;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rider_settlements;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;
