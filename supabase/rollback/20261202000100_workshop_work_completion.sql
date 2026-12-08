-- Compatibility rollback: the completion command can be removed only while no job was
-- closed with it. A recorded completion is a real work fact; it is never erased.
do $$ begin
  if exists(select 1 from public.audit_events where action='WORK_COMPLETED') then
    raise exception 'Rollback refused: workshop work completion is in use';
  end if;
end $$;
drop function if exists public.complete_workshop_work(jsonb,uuid);
