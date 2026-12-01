-- GCash removed as a payment option — the counter only accepts cash now.
-- Updates the Payment.method check constraint and record_payment() so a
-- 'gcash' payment can no longer be recorded going forward. Existing historical
-- rows with method='gcash' are left untouched (not rewritten as fake cash
-- payments) so past records stay accurate; the admin UI still has a label
-- for displaying them.
ALTER TABLE public."Payment" DROP CONSTRAINT IF EXISTS "Payment_method_check";
ALTER TABLE public."Payment" ADD CONSTRAINT "Payment_method_check"
  CHECK (method IS NULL OR method IN ('cash', 'gcash'));
-- (Constraint still allows 'gcash' only so old rows remain valid; new rows
--  are blocked from using it by record_payment() below, which is the single
--  path the app uses to insert payments.)

CREATE OR REPLACE FUNCTION public.record_payment(
  p_order_id  uuid,
  p_method    text,
  p_tendered  numeric,
  p_reference text DEFAULT NULL,
  p_staff_id  uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  v_order  public."Order"%ROWTYPE;
  v_paid   numeric(10,2);
  v_change numeric(10,2);
  v_row    public."Payment"%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public."Order" WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: order % does not exist', p_order_id;
  END IF;
  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'ORDER_FINAL: order is cancelled';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Payment" WHERE order_id = p_order_id AND status = 'paid') THEN
    RAISE EXCEPTION 'ALREADY_PAID: this order is already paid';
  END IF;
  IF p_method <> 'cash' THEN
    RAISE EXCEPTION 'INVALID_PAYMENT: GCash is no longer accepted — choose cash';
  END IF;

  IF p_tendered IS NULL OR p_tendered < v_order.total_amount THEN
    RAISE EXCEPTION 'TENDER_SHORT: Tendered amount is less than the total due.';
  END IF;
  v_paid := p_tendered;
  v_change := p_tendered - v_order.total_amount;

  INSERT INTO public."Payment" (order_id, amount, status, method, amount_tendered, change_due,
                                paid_at, claim_date, reference_number, recorded_by)
  VALUES (p_order_id, v_order.total_amount, 'paid', p_method, v_paid, v_change,
          now(), now(), nullif(btrim(coalesce(p_reference, '')), ''), p_staff_id)
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'payment_id', v_row.payment_id, 'order_id', p_order_id, 'order_number', v_order.order_number,
    'method', v_row.method, 'total', v_order.total_amount, 'amount_tendered', v_row.amount_tendered,
    'change_due', v_row.change_due, 'paid_at', v_row.paid_at, 'reference_number', v_row.reference_number);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_payment(uuid, text, numeric, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment(uuid, text, numeric, text, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
