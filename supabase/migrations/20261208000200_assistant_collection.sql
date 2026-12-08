-- A confirmed assistant collection creates and applies a receipt atomically.
create function public.assistant_apply_collection(payload jsonb, idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  previous private.command_results;
  request jsonb := jsonb_build_object('command','assistant.collection','payload',payload);
  document public.billing_documents;
  receipt jsonb;
  result jsonb;
  amount numeric;
  event_date date;
  customer_id uuid;
begin
  if auth.uid() is null or not public.has_permission('expenses.write') then
    raise exception using errcode='42501',message='PERMISSION_DENIED';
  end if;
  if idempotency_key is null or jsonb_typeof(payload) is distinct from 'object' then raise exception 'INVALID_COLLECTION'; end if;
  perform pg_advisory_xact_lock(6192,1);
  select * into previous from private.command_results where actor=auth.uid() and key=idempotency_key;
  if found then
    if previous.request<>request then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
    return previous.result;
  end if;
  amount:=(payload->>'amount')::numeric;
  event_date:=(payload->>'date')::date;
  if amount is null or amount<=0 or amount<>round(amount,2) or amount::text in ('NaN','Infinity','-Infinity') or event_date is null or not isfinite(event_date) or event_date>(now() at time zone 'America/El_Salvador')::date or nullif(btrim(payload->>'account'),'') is null or payload->>'method' not in ('Efectivo','Transferencia','Tarjeta') then raise exception 'INVALID_COLLECTION'; end if;
  select * into document from public.billing_documents where id=(payload->>'documentId')::uuid for update;
  if document.id is null then raise exception 'DOCUMENT_NOT_FOUND'; end if;
  customer_id:=private.canonical_customer(document.customer_id);
  if payload ? 'customerId' and private.canonical_customer((payload->>'customerId')::uuid) is distinct from customer_id then raise exception 'PAYMENT_CUSTOMER_MISMATCH'; end if;
  if event_date<document.issued_on or amount>private.document_balance(document.id,'infinity'::date) then raise exception 'PAYMENT_EXCEEDS_AVAILABLE_BALANCE'; end if;
  receipt:=public.execute_billing_command('pay',jsonb_build_object('customerId',customer_id,'amount',amount,'date',event_date,'method',payload->>'method','account',payload->>'account','reference',coalesce(payload->>'reference','')),md5(idempotency_key::text||':pay')::uuid);
  perform public.execute_billing_command('apply',jsonb_build_object('paymentId',receipt->>'id','documentId',document.id,'amount',amount,'date',event_date),md5(idempotency_key::text||':apply')::uuid);
  result:=jsonb_build_object('document_folio',document.folio_number,'amount',amount,'balance',private.document_balance(document.id,'infinity'::date),'payment_id',receipt->>'id');
  insert into private.command_results(actor,key,request,result) values(auth.uid(),idempotency_key,request,result);
  return result;
end $$;
revoke all on function public.assistant_apply_collection(jsonb,uuid) from public,anon;
grant execute on function public.assistant_apply_collection(jsonb,uuid) to authenticated;
