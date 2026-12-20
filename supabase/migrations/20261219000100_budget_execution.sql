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
