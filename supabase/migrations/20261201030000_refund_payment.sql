-- Paid orders could previously only be "Cancel"led — which cancelled the
-- order but left the Payment row sitting at status='paid' forever, with no
-- refund trail at all. For a paid order, the action is now "Refund"
-- instead: it marks the payment 'refunded', restores stock (same as a
-- cancel does), and moves the order to 'cancelled' (a refunded order is no
-- longer being fulfilled).
CREATE OR REPLACE FUNCTION public.refund_payment(
  p_order_id uuid,
  p_staff_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  v_order   public."Order"%ROWTYPE;
  v_payment public."Payment"%ROWTYPE;
  v_item    record;
  v_prev    integer;
BEGIN
  SELECT * INTO v_order FROM public."Order" WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: order % does not exist', p_order_id;
  END IF;

  SELECT * INTO v_payment FROM public."Payment"
    WHERE order_id = p_order_id AND status = 'paid' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_PAID: this order has no paid payment to refund';
  END IF;

  UPDATE public."Payment" SET status = 'refunded' WHERE payment_id = v_payment.payment_id;

  -- Restore stock, same as cancelling an unpaid order does.
  IF v_order.status <> 'cancelled' THEN
    FOR v_item IN
      SELECT product_id, quantity FROM public."OrderItem" WHERE order_id = p_order_id ORDER BY product_id
    LOOP
      SELECT stock_quantity INTO v_prev FROM public."Product" WHERE product_id = v_item.product_id FOR UPDATE;
      UPDATE public."Product" SET stock_quantity = stock_quantity + v_item.quantity
      WHERE product_id = v_item.product_id;
      INSERT INTO public."InventoryLog" (product_id, quantity, previous_stock, new_stock, type)
      VALUES (v_item.product_id, v_item.quantity, v_prev, v_prev + v_item.quantity, 'return');
    END LOOP;
  END IF;

  UPDATE public."Order" SET status = 'cancelled' WHERE order_id = p_order_id;

  RETURN jsonb_build_object(
    'order_id', p_order_id, 'payment_id', v_payment.payment_id,
    'order_number', v_order.order_number, 'refunded_amount', v_payment.amount);
END;
$function$;
REVOKE ALL ON FUNCTION public.refund_payment(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_payment(uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
