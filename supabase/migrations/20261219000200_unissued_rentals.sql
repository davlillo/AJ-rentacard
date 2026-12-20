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
