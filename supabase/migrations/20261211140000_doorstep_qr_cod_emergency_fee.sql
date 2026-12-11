-- ==============================================================================
-- NISSI SUPER STORES - DOORSTEP QR / COD ONLY & ₹10 EMERGENCY DELIVERY FEE
-- Removes Card & Prepaid UPI options, enforcing Doorstep UPI Scanner and COD,
-- and adds authoritative server-side ₹10 express surcharge for Emergency orders.
-- ==============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS emergency_fee numeric NOT NULL DEFAULT 0;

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
  v_emergency_fee numeric := 0;
  v_free_min numeric := 199;
  v_zone_fee numeric := 10;
  v_total_amount numeric := 0;

  v_coupon text;
  v_order_id text;
  v_access_token text;
  v_delivery_window text;
  v_clean_pincode text;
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
    'Cash on Delivery (COD)'
  ) THEN
    RAISE EXCEPTION 'Invalid payment method. Only Doorstep UPI Scanner and Cash on Delivery (COD) are accepted.';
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

  v_emergency_fee := CASE WHEN p_delivery_type = 'Emergency' THEN 10 ELSE 0 END;
  v_total_amount := GREATEST(0, v_subtotal - v_discount_amount) + v_delivery_fee + v_emergency_fee;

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
    emergency_fee,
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
    v_emergency_fee,
    ROUND(v_gst_amount, 2),
    v_total_amount,
    p_delivery_type,
    'Placed',
    v_delivery_window,
    p_delivery_type = 'Emergency',
    p_payment_method,
    'Unpaid (Collect at Doorstep)',
    coalesce(NULLIF(trim(v_settings.merchant_upi), ''), 'abicharan07@axl'),
    '',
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

GRANT ALL ON FUNCTION public.create_secure_order(text, text, text, text, text, jsonb, text, text, text) TO anon, authenticated, service_role;
