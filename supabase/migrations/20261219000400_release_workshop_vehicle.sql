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
