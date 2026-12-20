-- Money given back to a customer also left by a payment method. Until now only the account was kept, so
-- the diary and the totals per method showed every refund as «Sin especificar».
alter table public.payment_refunds add column refund_method text not null default ''
  check(refund_method in ('','Efectivo','Transferencia','Tarjeta'));
create or replace function private.capture_refund_account() returns trigger language plpgsql set search_path='' as $$
begin new.refund_account:=coalesce(nullif(btrim(current_setting('aj.refund_account',true)),''),'');
  new.refund_method:=coalesce(nullif(btrim(current_setting('aj.refund_method',true)),''),'');return new;end $$;
create or replace function public.execute_billing_command(command text,payload jsonb,idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;previous text;previous_account text;previous_method text;begin
  previous:=current_setting('aj.billing_allocations',true);previous_account:=current_setting('aj.refund_account',true);
  previous_method:=current_setting('aj.refund_method',true);
  perform set_config('aj.billing_allocations',coalesce((payload->'allocations')::text,''),true);
  perform set_config('aj.refund_account',coalesce(payload->>'refundAccount',''),true);
  perform set_config('aj.refund_method',coalesce(payload->>'refundMethod',''),true);
  result:=private.billing_command_before_grouped(command,payload,idempotency_key);
  perform set_config('aj.billing_allocations',coalesce(previous,''),true);
  perform set_config('aj.refund_account',coalesce(previous_account,''),true);
  perform set_config('aj.refund_method',coalesce(previous_method,''),true);return result;
end $$;
CREATE OR REPLACE FUNCTION public.cash_diary(from_date date, to_date date, account_filter text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;rows jsonb;begin
  result:=private.cash_diary_before_connected_money(from_date,to_date,account_filter);
  select coalesce(jsonb_agg(item||jsonb_build_object(
    'created_at',case item->>'source_type'
    when 'expense' then (select created_at from public.expenses where id=split_part(item->>'id',':',2))
    when 'receipt' then (select created_at from public.customer_payments where id=split_part(item->>'id',':',2)::uuid)
    when 'refund' then (select created_at from public.payment_refunds where id=split_part(item->>'id',':',2)::uuid)
    when 'cash' then (select created_at from public.cash_entries where id=split_part(item->>'id',':',2)::uuid) end,
    'method',case item->>'source_type'
    when 'expense' then (select method from public.expenses where id=split_part(item->>'id',':',2))
    when 'receipt' then (select method from public.customer_payments where id=split_part(item->>'id',':',2)::uuid)
    when 'refund' then (select nullif(refund_method,'') from public.payment_refunds where id=split_part(item->>'id',':',2)::uuid) end,
    'links',coalesce((select jsonb_agg(jsonb_build_object('orderId',l.order_id,'reservationId',l.reservation_id,'amount',l.amount,'kind',l.kind)
      order by l.order_id,l.reservation_id,l.kind) from private.cash_operation_links() l
      where l.source_type=item->>'source_type' and l.source_id=split_part(item->>'id',':',2)),'[]'),
    'linkable',item->>'source_type'='expense' and exists(select 1 from public.expenses e where e.id=split_part(item->>'id',':',2)
      and e.cost_center_id='workshop' and e.operation_id is null and e.vehicle_id is null and e.reservation_id is null
      and not exists(select 1 from public.workshop_costs c where c.linked_expense_id=e.id or c.expense_id=e.id)),
    'unapplied_amount',case when item->>'source_type'='receipt' then private.receipt_available(split_part(item->>'id',':',2)::uuid) else 0 end,
    'customer_id',case when item->>'source_type'='receipt' then (select p.customer_id from public.customer_payments p where p.id=split_part(item->>'id',':',2)::uuid) end,
    'folio_number',case when item->>'source_type'='receipt' then (select p.folio_number from public.customer_payments p where p.id=split_part(item->>'id',':',2)::uuid) end)
    order by item->>'date',item->>'id'),'[]') into rows from jsonb_array_elements(result->'rows') item;
  return result||jsonb_build_object('rows',rows);
end $function$;
