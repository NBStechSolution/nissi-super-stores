-- ==============================================================================
-- NISSI SUPER STORES - INTEGRITY & TRACKING HARDENING MIGRATION
-- Unique UTR guard, customer order_events RPC, automatic rider free-up on delivery,
-- and automatic stock_alerts status transition on restock.
-- ==============================================================================

-- 1. Prevent duplicate Prepaid UTR submissions across orders (ignore empty strings)
CREATE UNIQUE INDEX IF NOT EXISTS orders_unique_nonempty_customer_utr_idx
  ON public.orders (customer_utr)
  WHERE customer_utr IS NOT NULL AND trim(customer_utr) <> '';

-- 2. Token-scoped customer order_events RPC for live audit log timelines
CREATE OR REPLACE FUNCTION public.get_customer_order_events(
  p_order_id text,
  p_token text
) RETURNS SETOF public.order_events
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT e.*
  FROM public.order_events e
  JOIN public.orders o ON o.id = e.order_id
  WHERE o.id = p_order_id
    AND o.customer_access_token IS NOT NULL
    AND o.customer_access_token = p_token
  ORDER BY e.created_at ASC;
$$;

GRANT ALL ON FUNCTION public.get_customer_order_events(text, text) TO anon, authenticated, service_role;

-- 3. Auto-mark stock_alerts as 'Notified' when stock becomes positive after restock
CREATE OR REPLACE FUNCTION public.mark_stock_alerts_notified() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public'
AS $$
BEGIN
  IF coalesce(NEW.stock, 0) > 0 AND coalesce(OLD.stock, 0) <= 0 THEN
    UPDATE public.stock_alerts
    SET status = 'Notified'
    WHERE product_id = NEW.id
      AND status = 'Active';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mark_stock_alerts_notified ON public.products;
CREATE TRIGGER trg_mark_stock_alerts_notified
  AFTER UPDATE OF stock ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.mark_stock_alerts_notified();

-- 4. Update admin_update_order_status to automatically free idle riders upon 'Delivered'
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
  v_other_active integer := 0;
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

  IF p_status IN ('Delivered', 'Cancelled') AND v_order.assigned_rider_id IS NOT NULL THEN
    SELECT count(*) INTO v_other_active
    FROM public.orders
    WHERE assigned_rider_id = v_order.assigned_rider_id
      AND id <> p_order_id
      AND status NOT IN ('Delivered', 'Cancelled');

    IF v_other_active = 0 THEN
      UPDATE public.profiles
      SET status = 'available', updated_at = v_now
      WHERE id = v_order.assigned_rider_id AND status = 'busy';
    END IF;
  END IF;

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
