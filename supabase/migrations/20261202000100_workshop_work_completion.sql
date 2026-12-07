-- The Work stage had no explicit persisted completion: an issued amount or an open
-- task list is not evidence that the job was finished. This command records the
-- operator's completion decision, keeps the actor and an optional note in the audit
-- trail, and moves only this work order to its quality-control status.
create or replace function public.complete_workshop_work(payload jsonb,idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  prior private.command_results;
  request jsonb:=jsonb_build_object('command','workshop.complete','payload',payload);
  service_order public.work_orders;
  result jsonb;
  note text:=btrim(coalesce(payload->>'note',''));
begin
  if not public.has_permission('expenses.write') then
    raise exception using errcode='42501',message='PERMISSION_DENIED';
  end if;
  if idempotency_key is null or jsonb_typeof(payload) is distinct from 'object'
    or nullif(btrim(coalesce(payload->>'orderId','')),'') is null then
    raise exception 'INVALID_WORK_COMPLETION';
  end if;
  perform pg_advisory_xact_lock(6192,1);
  select * into prior from private.command_results where actor=auth.uid() and key=idempotency_key;
  if found then
    if prior.request<>request then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
    return prior.result;
  end if;
  select * into service_order from public.work_orders where id=payload->>'orderId' for update;
  if service_order.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if service_order.status='Entregado' then raise exception 'ORDER_NOT_OPEN'; end if;
  if (payload->>'expectedVersion')::integer is distinct from service_order.version then
    raise exception using errcode='23505',message='VERSION_CONFLICT';
  end if;
  if service_order.status='Control de calidad' then
    -- Repeating the confirmation is not a new completion fact.
    result:=to_jsonb(service_order);
  else
    update public.work_orders set status='Control de calidad',version=version+1
      where id=service_order.id returning to_jsonb(work_orders.*) into result;
    insert into public.audit_events(actor,entity,entity_id,action,before_data,after_data)
    values(auth.uid(),'work_orders',service_order.id,'WORK_COMPLETED',
      jsonb_build_object('status',service_order.status),
      jsonb_build_object('status','Control de calidad','note',note));
  end if;
  insert into private.command_results values(auth.uid(),idempotency_key,request,result);
  return result;
end;
$$;
revoke all on function public.complete_workshop_work(jsonb,uuid) from public,anon;
grant execute on function public.complete_workshop_work(jsonb,uuid) to authenticated;
