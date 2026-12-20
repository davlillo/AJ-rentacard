-- AJ Rent a Car: cambios posteriores a aj-esquema.sql, en orden.
-- Archivo generado con: node scripts/build-deploy-update.mjs
-- Ejecutar completo y una sola vez. Si algo falla, no se aplica nada.
begin;
set local search_path to public;

-- ===== 20261125000100_delivery_tasks_optional.sql =====
-- S3: open tasks are optional follow-up, not a delivery gate.
-- Money still blocks: an unclassified cost and an undecided budget revision keep their check.
-- Open timers still block because they are a running time fact, not a checklist item.
-- The body is patched in place so idempotency, version, exception, credit, reception,
-- insert and status updates stay byte-identical to the previous definition.
do $$declare definition text;anchor text;begin
  definition:=pg_get_functiondef('public.deliver_workshop_order(jsonb,uuid)'::regprocedure);
  if position('jsonb_array_length(checklist->''openTasks'')' in definition)=0 then return;end if;
  anchor:='or jsonb_array_length(checklist->''openTasks'')>0';
  if position(anchor in definition)=0 then raise exception 'DELIVERY_TASK_SOURCE_MISMATCH';end if;
  execute replace(definition,anchor,'');
end $$;
revoke all on function public.deliver_workshop_order(jsonb,uuid) from public,anon;
grant execute on function public.deliver_workshop_order(jsonb,uuid) to authenticated;

-- ===== 20261202000100_workshop_work_completion.sql =====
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

-- ===== 20261202000200_session_permissions.sql =====
-- One authorized round trip for the session's permissions and for the visible collection cards.
--
-- session_permissions() answers the same questions as the per-permission has_permission() calls
-- the browser used to make eleven times every fifteen seconds. It keeps the same rules by calling
-- has_permission itself, so owner/admin/reception/accountant and task access cannot diverge.
--
-- collection_case_files() is a safe batch over the existing, already-authorized case RPCs. It does
-- not reimplement money, does not widen RLS and returns only the files the inner functions allow.
create or replace function public.session_permissions() returns jsonb
language sql stable security definer set search_path='' as $$
  with keys(permission) as (
    values ('customers.read'),('customers.write'),('customers.merge'),('vehicles.read'),
      ('vehicles.write'),('orders.read'),('orders.write'),('expenses.read'),('expenses.write'),
      ('tasks.read'),('administration.write')
  ), granted as (
    select permission from keys where public.has_permission(permission)
    union
    select 'tasks.read' where public.has_task_access()
  )
  select jsonb_build_object(
    'permissions',coalesce((select jsonb_agg(permission order by permission) from granted),'[]'::jsonb),
    'taskAccess',public.has_task_access()
  );
$$;
revoke all on function public.session_permissions() from public,anon;
grant execute on function public.session_permissions() to authenticated;

create or replace function public.collection_case_files(rental_ids uuid[], order_ids text[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb:='{"rentals":{},"orders":{}}'::jsonb; booking uuid; order_id text; car uuid;
begin
  if auth.uid() is null or not public.has_permission('expenses.read') then
    raise exception using errcode='42501',message='PERMISSION_DENIED';
  end if;
  foreach booking in array coalesce(rental_ids,'{}'::uuid[]) loop
    result:=jsonb_set(result,array['rentals',booking::text],public.rental_case_file(booking));
  end loop;
  foreach order_id in array coalesce(order_ids,'{}'::text[]) loop
    select o.vehicle_id into car from public.work_orders o where o.id=order_id;
    if car is null then continue; end if;
    result:=jsonb_set(result,array['orders',order_id],public.vehicle_case_file(car,order_id));
  end loop;
  return result;
end $$;
revoke all on function public.collection_case_files(uuid[],text[]) from public,anon;
grant execute on function public.collection_case_files(uuid[],text[]) to authenticated;
notify pgrst,'reload schema';

-- ===== 20261203000100_departure_guard_reasons.sql =====
-- The departure guard used to raise one bundled error, so the operator could not tell a past
-- interval from a future one or from a vehicle that is not ready. Each guard keeps its exact
-- condition and order; only the reported reason becomes actionable. No condition is relaxed.
create table if not exists private.departure_guard_backups(
  signature text primary key, definition text not null);
insert into private.departure_guard_backups(signature,definition)
select 'public.execute_rental_command(text,jsonb,uuid)',
  pg_get_functiondef('public.execute_rental_command(text,jsonb,uuid)'::regprocedure)
on conflict(signature) do nothing;
do $$declare definition text;anchor text;replacement text;begin
  select b.definition into definition from private.departure_guard_backups b
    where signature='public.execute_rental_command(text,jsonb,uuid)';
  anchor:=$before$if booking.rental_state<>'Preparado' or car.status<>'Disponible' or car.readiness_hold or now()<booking.starts_at or now()>=booking.ends_at
        then raise exception 'RENTAL_NOT_READY_FOR_DEPARTURE'; end if;$before$;
  if position(anchor in definition)=0 then raise exception 'DEPARTURE_GUARD_SOURCE_MISMATCH';end if;
  replacement:=$after$if booking.rental_state<>'Preparado' then raise exception 'RENTAL_NOT_PREPARED'; end if;
      if car.status<>'Disponible' then raise exception 'RENTAL_VEHICLE_UNAVAILABLE'; end if;
      if car.readiness_hold then raise exception 'RENTAL_VEHICLE_NOT_READY'; end if;
      if now()<booking.starts_at then raise exception 'RENTAL_NOT_STARTED'; end if;
      if now()>=booking.ends_at then raise exception 'RENTAL_ENDED'; end if;$after$;
  execute replace(definition,anchor,replacement);
end $$;

-- ===== 20261208000200_assistant_collection.sql =====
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

-- ===== 20261219000100_budget_execution.sql =====
-- Real cost against the budget, line by line. A cost is either on a line of the governing
-- budget or visibly outside of it. Cash, costs, quotes and charges keep their own identities.

-- The approved scope governs the job; before any approval, its latest revision does.
create function private.governing_estimate(target_order text) returns uuid
language sql stable set search_path='' as $$
  select e.id from public.estimate_versions e join public.work_orders o on o.id=e.order_id
  where e.order_id=target_order
  order by coalesce(e.id=o.active_estimate_id and e.status='Aprobado',false) desc,e.revision desc limit 1;
$$;

-- Budget versions are full copies without line identities: the same line is the one with the
-- same description and kind, the closest one when it appears more than once.
create function private.budget_line_index(source_estimate uuid,source_index integer,target_estimate uuid) returns integer
language sql stable set search_path='' as $$
  select case when source_estimate=target_estimate then source_index else (
    select (t.position-1)::integer
    from public.estimate_versions s,public.estimate_versions q,jsonb_array_elements(q.snapshot->'lines') with ordinality t(line,position)
    where s.id=source_estimate and q.id=target_estimate
      and lower(btrim(t.line->>'description'))=lower(btrim(s.snapshot->'lines'->source_index->>'description'))
      and t.line->>'kind' is not distinct from s.snapshot->'lines'->source_index->>'kind'
    order by abs(t.position-1-source_index),t.position limit 1) end;
$$;

create function private.order_budget_execution(target_order text) returns jsonb
language plpgsql stable set search_path='' as $$
declare job public.work_orders;quote public.estimate_versions;lines jsonb;outside jsonb;internal boolean;
  spent numeric;outside_spent numeric;pending numeric;committed numeric;complete boolean;budgeted numeric;price numeric;billed numeric;receivable numeric;
begin
  select * into job from public.work_orders where id=target_order;
  if job.id is null then return null;end if;
  select * into quote from public.estimate_versions where id=private.governing_estimate(job.id);
  internal:=job.internal_job or (select ownership from public.vehicles where id=job.vehicle_id)='Propio';
  with costs as (
    select c.*,coalesce(e.method,case when c.kind='Compra directa' then 'Crédito' end) method,coalesce(e.account,'') account,
      case when c.kind='Compra directa' then c.amount-coalesce((select sum(p.amount) from public.expenses p where p.direct_purchase_cost_id=c.id),0) else 0 end owed
    from public.workshop_costs c left join public.expenses e on e.id=coalesce(c.expense_id,c.linked_expense_id) where c.order_id=job.id
  ),parts as (
    select a.cost_id,a.amount,case when a.estimate_id is not null then private.budget_line_index(a.estimate_id,a.line_index,quote.id) end line_index,
      (select (q.snapshot->'lines'->a.line_index->>'price')::numeric from public.estimate_versions q
        where q.id=a.estimate_id and q.revision>quote.revision and q.status='Borrador') proposed_price
    from public.cost_allocations a join costs c on c.id=a.cost_id where a.active
    union all
    select c.id,c.amount-coalesce((select sum(a.amount) from public.cost_allocations a where a.cost_id=c.id and a.active),0),null::integer,null::numeric from costs c
  ),entries as (
    select p.line_index,p.amount,c.occurred_at,jsonb_build_object('id',c.id,'version',c.version,'description',c.description,'amount',p.amount,
      'date',c.occurred_at,'method',c.method,'account',c.account,'supplier',c.supplier,'owed',c.owed,'disposition',c.disposition,'proposedPrice',p.proposed_price,
      'group',case when p.line_index is not null then 'line' when p.proposed_price is not null then 'proposed' when c.disposition='Adicional autorizado' then 'additional'
        when c.disposition in ('Interno','Absorbido') then 'business' else 'review' end) detail
    from parts p join costs c on c.id=p.cost_id where p.amount<>0
  ),budget as (
    select (l.position-1)::integer index,l.line,
      case when l.line->>'unitCost' is not null then (l.line->>'cost')::numeric end planned_cost,(l.line->>'price')::numeric line_price,
      coalesce((select sum(e.amount) from entries e where e.line_index=l.position-1),0) actual
    from jsonb_array_elements(coalesce(quote.snapshot->'lines','[]')) with ordinality l(line,position)
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('index',b.index,'description',b.line->>'description','kind',b.line->>'kind',
      'quantity',(b.line->>'quantity')::numeric,'price',b.line_price,'planned',b.planned_cost,'actual',b.actual,
      'costs',coalesce((select jsonb_agg(e.detail order by e.occurred_at,e.detail->>'id') from entries e where e.line_index=b.index),'[]')) order by b.index) from budget b),'[]'),
    coalesce((select jsonb_agg(e.detail order by e.occurred_at,e.detail->>'id') from entries e where e.line_index is null),'[]'),
    coalesce((select sum(e.amount) from entries e),0),coalesce((select sum(e.amount) from entries e where e.line_index is null),0),
    coalesce((select sum(c.owed) from costs c),0),
    coalesce((select sum(greatest(coalesce(b.planned_cost,b.actual),b.actual)) from budget b),0),
    (select bool_and(b.planned_cost is not null) from budget b),(select sum(b.planned_cost) from budget b)
  into lines,outside,spent,outside_spent,pending,committed,complete,budgeted;
  price:=case when quote.id is not null and not internal then (quote.snapshot->>'total')::numeric end;
  -- Same scoped sources as the delivery review, so a grouped document counts only its share.
  select coalesce(sum(s.scope_amount),0) into billed from private.vehicle_document_sources(job.vehicle_id,job.id) s;
  receivable:=billed-coalesce((select sum(case a.kind when 'Aplicacion' then a.scope_amount else -a.scope_amount end)
    from private.vehicle_application_sources(job.vehicle_id,job.id) a),0)-coalesce((select sum(c.scope_amount)
    from private.vehicle_credit_sources(job.vehicle_id,job.id) c),0);
  return jsonb_build_object('orderId',job.id,'service',job.service,'status',job.status,'internal',internal,'vehicleId',job.vehicle_id,
    'quoteId',quote.id,'quoteFolio',quote.folio_number,'revision',quote.revision,'quoteStatus',quote.status,
    'price',price,'budgeted',budgeted,'costComplete',coalesce(complete,false),'actual',spent,'outsideActual',outside_spent,
    'supplierPending',pending,'billed',billed,'receivable',receivable,
    'unbilled',case when internal or quote.status is distinct from 'Aprobado' then 0 else greatest(price-billed,0) end,'margin',price-spent,
    'projectedMargin',case when complete then price-committed-outside_spent end,'lines',lines,'outside',outside);
end $$;

create function public.budget_execution(order_id text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.has_permission('expenses.read') then raise exception using errcode='42501',message='PERMISSION_DENIED';end if;
  return coalesce((select jsonb_agg(private.order_budget_execution(o.id) order by o.created_at desc,o.id) from (
    select w.id,w.created_at from public.work_orders w where (budget_execution.order_id is null or w.id=budget_execution.order_id)
      and (budget_execution.order_id is not null or exists(select 1 from public.estimate_versions e where e.order_id=w.id)
        or exists(select 1 from public.workshop_costs c where c.order_id=w.id))) o),'[]');
end $$;

-- An extra for the client never exists without its price: the cost and the new budget version
-- that charges it are one operation. The agreed total only grows by that price, after approval.
create function private.propose_budget_extra(cost public.workshop_costs,price numeric,note text) returns public.workshop_costs
language plpgsql set search_path='' as $$
declare latest public.estimate_versions;base public.estimate_versions;lines jsonb;copied numeric;discount numeric;
begin
  if price is null or price<=0 or price<>round(price,2) or price::text in ('NaN','Infinity') then raise exception 'EXTRA_PRICE_REQUIRED';end if;
  select * into latest from public.estimate_versions where order_id=cost.order_id order by revision desc limit 1;
  -- A rejected version never became the agreed scope: start again from the governing one.
  if latest.status='Rechazado' then select e.* into base from public.estimate_versions e join public.work_orders o on o.active_estimate_id=e.id
    where o.id=cost.order_id and e.status='Aprobado';
  else base:=latest;end if;
  -- Moving a cost that already had a line of its own must not duplicate that line.
  update public.cost_allocations set active=false where cost_id=cost.id and active;
  update public.workshop_costs set disposition='Pendiente',estimate_id=null,version=version+1,reason=note where id=cost.id returning * into cost;
  select coalesce(jsonb_agg(jsonb_build_object('description',l->>'description','kind',l->>'kind','quantity',l->'quantity',
    'unitPrice',l->'unitPrice','unitCost',l->'unitCost') order by position),'[]'),coalesce(sum(round((l->>'quantity')::numeric*(l->>'unitPrice')::numeric,2)),0)
    into lines,copied from jsonb_array_elements(coalesce(base.snapshot->'lines','[]')) with ordinality x(l,position);
  discount:=copied-coalesce((base.snapshot->>'subtotal')::numeric,copied)+coalesce((base.snapshot->>'discount')::numeric,0);
  if discount<0 then raise exception 'QUOTE_NEEDS_EDITOR';end if;
  perform public.record_connected_quote(jsonb_build_object('orderId',cost.order_id,'parentId',latest.id,'reason',note,'discount',discount,
    'lines',lines||jsonb_build_array(jsonb_build_object('description',cost.description,'kind','Material','quantity','1','unitPrice',price::text,
      'unitCost',cost.amount::text,'sourceCostId',cost.id,'sourceCostVersion',cost.version))),gen_random_uuid());
  select * into cost from public.workshop_costs where id=cost.id;
  return cost;
end $$;

-- One decision per cost. Delivered jobs accept it only from management, as any late adjustment.
create function private.apply_budget_relation(target_cost uuid,relation jsonb,note text) returns public.workshop_costs
language plpgsql set search_path='' as $$
declare cost public.workshop_costs;job public.work_orders;quote public.estimate_versions;internal boolean;
  kind text:=relation->>'kind';line integer;outcome text;scope uuid;
begin
  if kind is null or kind not in ('line','extra','business','review') then raise exception 'INVALID_BUDGET_RELATION';end if;
  select * into cost from public.workshop_costs where id=target_cost for update;
  if cost.id is null then raise exception 'COST_NOT_FOUND';end if;
  select * into job from public.work_orders where id=cost.order_id for update;
  if job.status='Entregado' and not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner')
    then raise exception 'DELIVERY_ADJUSTMENT_REQUIRES_MANAGEMENT';end if;
  internal:=job.internal_job or (select ownership from public.vehicles where id=job.vehicle_id)='Propio';
  select * into quote from public.estimate_versions where id=private.governing_estimate(job.id);
  if kind='line' then
    if quote.id is null or quote.id::text is distinct from relation->>'estimateId' then raise exception 'BUDGET_VERSION_CHANGED';end if;
    line:=(relation->>'lineIndex')::integer;
    if line is null or line not between 0 and jsonb_array_length(quote.snapshot->'lines')-1 then raise exception 'ESTIMATE_LINE_MISMATCH';end if;
    outcome:=case when internal then 'Interno' when quote.status='Aprobado' then 'Incluido' else 'Pendiente' end;
  elsif kind='extra' then
    if internal then raise exception 'INTERNAL_VEHICLE_NOT_A_SALE';end if;
    return private.propose_budget_extra(cost,(relation->>'price')::numeric,note);
  else outcome:=case when kind='review' then 'Pendiente' when internal then 'Interno' else 'Absorbido' end;end if;
  if outcome='Incluido' then scope:=quote.id;end if;
  update public.cost_allocations set active=false where cost_id=cost.id and active;
  if kind='line' then
    insert into public.cost_allocations(cost_id,estimate_id,line_index,description,amount,reason,created_by)
    values(cost.id,quote.id,line,cost.description,cost.amount,note,auth.uid());
  end if;
  update public.workshop_costs set disposition=outcome,estimate_id=scope,version=version+1,
    reason=case when job.status='Entregado' then 'Ajuste posterior a entrega: ' else '' end||note where id=cost.id returning * into cost;
  if cost.expense_id is not null then update public.expenses set disposition=cost.disposition where id=cost.expense_id;end if;
  return cost;
end $$;

create function private.budget_relation_note(relation jsonb,reason text) returns text
language sql immutable set search_path='' as $$
  select coalesce(nullif(btrim(reason),''),case relation->>'kind' when 'line' then 'Gasto de una partida del presupuesto.'
    when 'extra' then 'Gasto adicional que se cobrará al cliente.' when 'business' then 'Gasto fuera del presupuesto a cargo del negocio.'
    else 'Gasto por asignar al presupuesto.' end);
$$;

create function public.assign_budget_cost(payload jsonb,idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior private.command_results;request jsonb:=jsonb_build_object('command','budget.assign','payload',payload);result jsonb;current integer;
begin
  if not public.has_permission('expenses.write') then raise exception using errcode='42501',message='PERMISSION_DENIED';end if;
  if idempotency_key is null or jsonb_typeof(payload) is distinct from 'object' or length(payload->>'reason')>2000 then raise exception 'INVALID_REQUEST';end if;
  perform pg_advisory_xact_lock(6192,1);
  select * into prior from private.command_results where actor=auth.uid() and key=idempotency_key;
  if found then if prior.request<>request then raise exception 'IDEMPOTENCY_CONFLICT';end if;return prior.result;end if;
  select version into current from public.workshop_costs where id=(payload->>'costId')::uuid for update;
  if current is null then raise exception 'COST_NOT_FOUND';end if;
  if current is distinct from (payload->>'expectedVersion')::integer then raise exception 'VERSION_CONFLICT';end if;
  result:=to_jsonb(private.apply_budget_relation((payload->>'costId')::uuid,payload->'relation',
    private.budget_relation_note(payload->'relation',payload->>'reason')));
  insert into private.command_results values(auth.uid(),idempotency_key,request,result);return result;
end $$;

-- One capture: what was bought, how it was paid and which budget line it belongs to. «Crédito»
-- is a purchase still owed to the supplier: a cost today and a cash outflow only when paid.
create function public.record_workshop_expense(payload jsonb,idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior private.command_results;request jsonb:=jsonb_build_object('command','budget.expense','payload',payload);
  result jsonb;saved jsonb;job public.work_orders;cost public.workshop_costs;value numeric;day date;method text:=payload->>'method';note text;purchase jsonb;deposit numeric;
begin
  if not public.has_permission('expenses.write') then raise exception using errcode='42501',message='PERMISSION_DENIED';end if;
  if idempotency_key is null or jsonb_typeof(payload) is distinct from 'object' or length(payload->>'reason')>2000 then raise exception 'INVALID_REQUEST';end if;
  perform pg_advisory_xact_lock(6192,1);
  select * into prior from private.command_results where actor=auth.uid() and key=idempotency_key;
  if found then if prior.request<>request then raise exception 'IDEMPOTENCY_CONFLICT';end if;return prior.result;end if;
  value:=(payload->>'amount')::numeric;day:=(payload->>'date')::date;
  if value is null or value<=0 or value<>round(value,2) or value::text in ('NaN','Infinity','-Infinity') then raise exception 'INVALID_AMOUNT';end if;
  if day is null or not isfinite(day) or day>(now() at time zone 'America/El_Salvador')::date then raise exception 'INVALID_DATE';end if;
  if method is null or method not in ('Efectivo','Transferencia','Tarjeta','Crédito') then raise exception 'INVALID_PAYMENT_METHOD';end if;
  select * into job from public.work_orders where id=payload->>'orderId' for update;
  if job.id is null then raise exception 'ORDER_NOT_FOUND';end if;
  note:=private.budget_relation_note(payload->'relation',payload->>'reason');
  if method='Crédito' then
    if nullif(btrim(payload->>'supplier'),'') is null then raise exception 'SUPPLIER_REQUIRED';end if;
    purchase:=jsonb_build_object('orderId',job.id,'description',payload->>'concept','quantity','1','unitCost',value::text,
      'supplier',payload->>'supplier','date',day,'reason',note,
      'sourceReference',coalesce(nullif(btrim(payload->>'support'),''),'Sin factura · '||left(gen_random_uuid()::text,8)));
    if job.status='Entregado' then saved:=public.execute_delivery_cost_adjustment('purchase',purchase,gen_random_uuid());
    else saved:=public.execute_cost_command('purchase',purchase,gen_random_uuid());end if;
    cost:=private.apply_budget_relation((saved->>'id')::uuid,payload->'relation',note);
    if jsonb_typeof(payload->'deposit')='object' then
      deposit:=(payload->'deposit'->>'amount')::numeric;
      if deposit is null or deposit<=0 or deposit>=value then raise exception 'INVALID_DEPOSIT';end if;
      saved:=public.pay_direct_purchase(cost.id,jsonb_build_object('amount',deposit::text,'date',day,'method',payload->'deposit'->>'method',
        'account',payload->'deposit'->>'account'),gen_random_uuid());
    else saved:=null;end if;
    result:=jsonb_build_object('expenseId',saved->>'id','cost',to_jsonb(cost));
  else
    saved:=public.record_linked_expense(jsonb_build_object('concept',payload->>'concept','category',payload->>'category','amount',payload->>'amount',
      'date',day,'method',method,'account',payload->>'account','support',coalesce(payload->>'support',''),'reason',note,
      'allocations',jsonb_build_array(jsonb_build_object('orderId',job.id,'amount',payload->>'amount'))),gen_random_uuid());
    cost:=private.apply_budget_relation((saved->'costs'->0->>'id')::uuid,payload->'relation',note);
    result:=jsonb_build_object('expenseId',saved->>'id','cost',to_jsonb(cost));
  end if;
  insert into private.command_results values(auth.uid(),idempotency_key,request,result);return result;
end $$;

-- A cost already placed on a line needs no second decision once the client approves that line.
create function private.include_approved_budget_costs() returns trigger
language plpgsql security definer set search_path='' as $$
declare internal boolean;
begin
  if new.status<>'Aprobado' or old.status='Aprobado' then return new;end if;
  select o.internal_job or v.ownership='Propio' into internal from public.work_orders o join public.vehicles v on v.id=o.vehicle_id where o.id=new.order_id;
  update public.workshop_costs c set disposition=case when internal then 'Interno' else 'Incluido' end,
    estimate_id=case when internal then null else new.id end,version=c.version+1,reason='Partida incluida en el presupuesto aprobado.'
  where c.order_id=new.order_id and c.disposition='Pendiente' and c.amount=(select coalesce(sum(a.amount),0) from public.cost_allocations a
    where a.cost_id=c.id and a.active and a.estimate_id is not null and private.budget_line_index(a.estimate_id,a.line_index,new.id) is not null);
  update public.expenses e set disposition=c.disposition from public.workshop_costs c
    where c.order_id=new.order_id and c.expense_id=e.id and e.disposition is distinct from c.disposition;
  return new;
end $$;
create trigger include_approved_budget_costs after update of status on public.estimate_versions
  for each row execute function private.include_approved_budget_costs();

-- The diary says how each movement was paid. Refunds and treasury entries never stored a method.
create table private.budget_execution_functions(signature text primary key,definition text not null);
insert into private.budget_execution_functions select s,pg_get_functiondef(s::regprocedure) from unnest(array['public.cash_diary(date,date,text)']) s;
do $$declare definition text;begin
  definition:=pg_get_functiondef('public.cash_diary(date,date,text)'::regprocedure);
  if position('''links'',coalesce' in definition)=0 then raise exception 'BUDGET_DIARY_SOURCE_MISMATCH';end if;
  execute replace(definition,'''links'',coalesce',$replacement$'method',case item->>'source_type'
    when 'expense' then (select method from public.expenses where id=split_part(item->>'id',':',2))
    when 'receipt' then (select method from public.customer_payments where id=split_part(item->>'id',':',2)::uuid) end,
    'links',coalesce$replacement$);
end $$;

revoke all on table private.budget_execution_functions from public,anon,authenticated;
revoke all on function private.governing_estimate(text),private.budget_line_index(uuid,integer,uuid),private.order_budget_execution(text),
  private.propose_budget_extra(public.workshop_costs,numeric,text),private.apply_budget_relation(uuid,jsonb,text),private.budget_relation_note(jsonb,text),private.include_approved_budget_costs() from public,anon,authenticated;
revoke all on function public.budget_execution(text),public.assign_budget_cost(jsonb,uuid),public.record_workshop_expense(jsonb,uuid) from public,anon;
grant execute on function public.budget_execution(text),public.assign_budget_cost(jsonb,uuid),public.record_workshop_expense(jsonb,uuid) to authenticated;

-- ===== 20261219000200_unissued_rentals.sql =====
-- Agreed rental money that nobody has charged yet. The rental folio already computes it one folio at a
-- time; the dashboard, the customer list and the assistant need the same answer for every rental.
-- Same rule as rentalAccounts(): the agreed total minus the documents of the period, or minus the money
-- already applied when no document of the period exists. An inspection extra never reduces the period.
create function public.unissued_rentals() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.has_permission('expenses.read') then raise exception using errcode='42501',message='PERMISSION_DENIED';end if;
  return coalesce((select jsonb_agg(jsonb_build_object('reservationId',item.id,'folio',item.folio_number,'customerId',item.customer_id,
      'customer',item.customer,'plate',item.plate,'state',item.rental_state,'handedOver',item.rental_state<>'Preparado',
      'agreed',item.total,'issued',item.charged,'amount',item.total-item.covered) order by item.starts_at,item.id)
    from (select r.id,r.folio_number,private.canonical_customer(r.customer_id) customer_id,r.customer_snapshot->>'name' customer,
        r.vehicle_snapshot->>'plate' plate,r.rental_state,r.starts_at,r.total,period.charged,
        case when period.charged>0 then period.charged else paid.amount end covered
      from public.reservations r
      cross join lateral (select coalesce(sum(s.scope_amount),0) charged from private.reservation_document_sources(r.id) s
        join public.billing_documents d on d.id=s.document_id where coalesce(d.source_key,'') not like 'rental-extra:%') period
      cross join lateral (select coalesce(sum(case a.kind when 'Aplicacion' then a.amount else -a.amount end),0) amount
        from private.reservation_payment_sources(r.id) a join public.billing_documents d on d.id=a.document_id
        where coalesce(d.source_key,'') not like 'rental-extra:%') paid
      where r.status='Confirmada' and not r.open_ended and r.total>0) item
    where item.total>item.covered),'[]');
end $$;
revoke all on function public.unissued_rentals() from public,anon;
grant execute on function public.unissued_rentals() to authenticated;

-- ===== 20261219000300_refund_method.sql =====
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

-- ===== 20261219000400_release_workshop_vehicle.sql =====
-- A vehicle of the business stayed «En taller» for ever after its job was delivered: the delivery keeps it out of
-- the rental fleet on purpose until somebody checks it, but no command made it available again. This one does,
-- with the note of the person who checked it. A vehicle returned from a rental keeps its own review.
create or replace function public.release_workshop_vehicle(payload jsonb,idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare request jsonb:=jsonb_build_object('command','release_workshop_vehicle','payload',payload);
  prior private.command_results;car public.vehicles;moment timestamptz;note text:=nullif(btrim(payload->>'note'),'');result jsonb;
begin
  if not public.has_permission('orders.write') then raise exception using errcode='42501',message='PERMISSION_DENIED';end if;
  if idempotency_key is null then raise exception 'IDEMPOTENCY_KEY_REQUIRED';end if;
  -- The same lock as the reservations: nobody can book the vehicle while it is being released.
  perform pg_advisory_xact_lock(6192,1);
  select * into prior from private.command_results where actor=auth.uid() and key=idempotency_key;
  if found then
    if prior.request is distinct from request then raise exception 'IDEMPOTENCY_CONFLICT';end if;
    return prior.result;
  end if;
  if note is null or length(note)>2000 then raise exception 'RELEASE_NOTE_REQUIRED';end if;
  select * into car from public.vehicles where id=(payload->>'vehicleId')::uuid for update;
  if not found then raise exception 'VEHICLE_NOT_FOUND';end if;
  if car.version is distinct from (payload->>'expectedVersion')::int then raise exception 'VERSION_CONFLICT';end if;
  if car.status<>'En taller' then raise exception 'VEHICLE_NOT_IN_WORKSHOP';end if;
  if car.readiness_hold then raise exception 'RETURN_CLEANING_REQUIRED';end if;
  moment:=clock_timestamp();
  if exists(select 1 from public.work_orders o where o.vehicle_id=car.id and o.status not in ('Entregado','Presupuesto'))
    or exists(select 1 from public.reservations r where r.vehicle_id=car.id and r.rental_state='Entregado')
    or exists(select 1 from public.vehicle_commitments c where c.vehicle_id=car.id and c.active and c.kind<>'Reserva'
      and c.starts_at<=moment and c.ends_at>moment) then raise exception 'VEHICLE_STILL_COMMITTED';end if;
  insert into public.vehicle_commitments(vehicle_id,kind,starts_at,ends_at,active,reason,created_by)
    values(car.id,'Limpieza',moment-interval '1 second',moment,false,'Disponible tras el taller: '||note,auth.uid());
  update public.vehicles set status='Disponible',version=version+1 where id=car.id returning * into car;
  result:=to_jsonb(car);
  insert into private.command_results values(auth.uid(),idempotency_key,request,result);
  return result;
end $$;
revoke all on function public.release_workshop_vehicle(jsonb,uuid) from public,anon;
grant execute on function public.release_workshop_vehicle(jsonb,uuid) to authenticated;

commit;
