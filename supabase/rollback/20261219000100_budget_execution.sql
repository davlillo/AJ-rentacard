-- Refuse to discard decisions recorded with this workflow.
do $$begin
  if exists(select 1 from private.command_results where request->>'command' in ('budget.assign','budget.expense'))
    then raise exception 'Rollback refused: budget execution records are in use';end if;
end $$;
do $$declare item record;begin
  for item in select * from private.budget_execution_functions loop execute item.definition;end loop;
end $$;
drop trigger include_approved_budget_costs on public.estimate_versions;
drop function public.budget_execution(text),public.assign_budget_cost(jsonb,uuid),public.record_workshop_expense(jsonb,uuid);
drop function private.include_approved_budget_costs(),private.apply_budget_relation(uuid,jsonb,text),private.propose_budget_extra(public.workshop_costs,numeric,text),private.budget_relation_note(jsonb,text),
  private.order_budget_execution(text),private.budget_line_index(uuid,integer,uuid),private.governing_estimate(text);
drop table private.budget_execution_functions;
