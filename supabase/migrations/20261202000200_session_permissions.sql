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
