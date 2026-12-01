-- Applies the VAT rate and senior citizen/PWD discount (now configurable in
-- Admin → Settings) to order totals, instead of them only being editable
-- numbers with no effect on what a customer actually pays.
--
-- Pricing convention: Product prices are VAT-inclusive (as shown to
-- customers, "incl. taxes"). A senior/PWD walk-in sale, per Philippine law
-- (RA 9994 / RA 10754), is both VAT-exempt AND gets the discount rate off —
-- applied to the VAT-exclusive price, not the VAT-inclusive one:
--   net_of_vat   = gross_price / (1 + vat_rate/100)
--   discount     = net_of_vat * (senior_discount_rate/100)
--   payable      = net_of_vat - discount
-- A regular sale keeps paying the VAT-inclusive sticker price unchanged —
-- only a verified senior/PWD walk-in sale (POS, face-to-face) gets this.

ALTER TABLE public."Order"
  ADD COLUMN IF NOT EXISTS subtotal_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS is_senior_discount boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vat_rate_applied numeric(5,2),
  ADD COLUMN IF NOT EXISTS senior_discount_percent_applied numeric(5,2),
  ADD COLUMN IF NOT EXISTS discount_amount numeric(10,2) NOT NULL DEFAULT 0;

-- Backfill existing rows so the new columns are never null for old orders.
UPDATE public."Order" SET subtotal_amount = total_amount WHERE subtotal_amount IS NULL;

-- The previous place_order had 6 parameters; adding a 7th creates a new
-- overload rather than replacing it unless the old one is dropped first,
-- which would leave two ambiguous versions callable side by side.
DROP FUNCTION IF EXISTS public.place_order(uuid, jsonb, text, text, uuid, boolean);

CREATE OR REPLACE FUNCTION public.place_order(
  p_customer_id      uuid,
  p_items            jsonb,
  p_pickup_branch    text    DEFAULT NULL,
  p_notes            text    DEFAULT NULL,
  p_prescription_id  uuid    DEFAULT NULL,
  p_skip_rx_check    boolean DEFAULT false,
  p_senior_discount  boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  v_order_id uuid;
  v_line     record;
  v_product  public."Product"%ROWTYPE;
  v_subtotal numeric(10,2) := 0;
  v_total    numeric(10,2) := 0;
  v_discount numeric(10,2) := 0;
  v_vat_rate numeric(5,2) := 0;
  v_senior_rate numeric(5,2) := 0;
  v_needs_rx boolean := false;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'ORDER_EMPTY: no items were provided';
  END IF;

  INSERT INTO public."Order" (customer_id, pickup_branch, notes, prescription_id)
  VALUES (p_customer_id,
          left(nullif(btrim(p_pickup_branch), ''), 100),
          left(nullif(btrim(p_notes), ''), 500),
          p_prescription_id)
  RETURNING order_id INTO v_order_id;

  FOR v_line IN
    SELECT (e ->> 'product_id')::uuid AS product_id, sum((e ->> 'quantity')::int) AS quantity
    FROM jsonb_array_elements(p_items) AS e
    GROUP BY 1
    ORDER BY 1
  LOOP
    IF v_line.quantity <= 0 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY: quantity must be greater than zero';
    END IF;

    SELECT * INTO v_product FROM public."Product" WHERE product_id = v_line.product_id FOR UPDATE;
    IF NOT FOUND OR NOT v_product.is_active THEN
      RAISE EXCEPTION 'PRODUCT_UNAVAILABLE: product % is unavailable', v_line.product_id;
    END IF;
    IF v_product.stock_quantity < v_line.quantity THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: % has only % left', v_product.name, v_product.stock_quantity;
    END IF;
    IF v_product.requires_rx THEN v_needs_rx := true; END IF;

    INSERT INTO public."OrderItem" (order_id, product_id, quantity, unit_price)
    VALUES (v_order_id, v_product.product_id, v_line.quantity, v_product.price);

    UPDATE public."Product" SET stock_quantity = stock_quantity - v_line.quantity
    WHERE product_id = v_product.product_id;

    INSERT INTO public."InventoryLog" (product_id, quantity, previous_stock, new_stock, type)
    VALUES (v_product.product_id, -v_line.quantity, v_product.stock_quantity,
            v_product.stock_quantity - v_line.quantity, 'sale');

    v_subtotal := v_subtotal + v_product.price * v_line.quantity;
  END LOOP;

  IF v_needs_rx AND NOT p_skip_rx_check THEN
    IF p_prescription_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public."Prescription"
      WHERE prescription_id = p_prescription_id AND customer_id = p_customer_id AND status = 'verified'
    ) THEN
      RAISE EXCEPTION 'RX_REQUIRED: a verified prescription is required for Rx medicines';
    END IF;
  END IF;

  IF p_senior_discount THEN
    SELECT vat_rate_percent, senior_discount_percent INTO v_vat_rate, v_senior_rate
    FROM public."Settings" WHERE id = 1;
    v_vat_rate := coalesce(v_vat_rate, 12.00);
    v_senior_rate := coalesce(v_senior_rate, 20.00);
    -- Remove VAT from the VAT-inclusive subtotal, then apply the discount
    -- to that VAT-exclusive amount (RA 9994 / RA 10754).
    v_total := round(v_subtotal / (1 + v_vat_rate / 100), 2);
    v_discount := round(v_total * (v_senior_rate / 100), 2);
    v_total := v_total - v_discount;
  ELSE
    v_total := v_subtotal;
  END IF;

  UPDATE public."Order" SET
    total_amount = v_total,
    subtotal_amount = v_subtotal,
    is_senior_discount = p_senior_discount,
    vat_rate_applied = CASE WHEN p_senior_discount THEN v_vat_rate ELSE NULL END,
    senior_discount_percent_applied = CASE WHEN p_senior_discount THEN v_senior_rate ELSE NULL END,
    discount_amount = v_discount
  WHERE order_id = v_order_id;

  RETURN jsonb_build_object(
    'order_id', v_order_id, 'total_amount', v_total, 'subtotal_amount', v_subtotal,
    'discount_amount', v_discount, 'is_senior_discount', p_senior_discount, 'status', 'pending');
END;
$function$;

REVOKE ALL ON FUNCTION public.place_order(uuid, jsonb, text, text, uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, jsonb, text, text, uuid, boolean, boolean) TO service_role;

NOTIFY pgrst, 'reload schema';
