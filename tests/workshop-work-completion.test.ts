import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The Work stage needs a real persisted completion. This guards the additive command
// that records it: permission, guarded status transition, audit evidence and the
// client export. Payment, open tasks and a local state are not completion evidence.

const migration=readFileSync('supabase/migrations/20261202000100_workshop_work_completion.sql','utf8');
const client=readFileSync('src/lib/supabase/workshop.ts','utf8');

test('The completion command is additive, guarded and audited',()=>{
  assert.match(migration,/create (?:or replace )?function public\.complete_workshop_work\(payload jsonb,idempotency_key uuid\)/);
  assert.match(migration,/has_permission\('expenses\.write'\)/);
  assert.match(migration,/status='Entregado' then raise exception 'ORDER_NOT_OPEN'/);
  assert.match(migration,/'VERSION_CONFLICT'/);
  assert.match(migration,/status='Control de calidad'/);
  assert.match(migration,/'WORK_COMPLETED'/);
  assert.match(migration,/insert into private\.command_results/);
  assert.match(migration,/grant execute on function public\.complete_workshop_work\(jsonb,uuid\) to authenticated/);
  assert.doesNotMatch(migration,/'Entregado'\)/,'completion does not deliver the vehicle');
});

test('The client export names the command and keeps the payload shape',()=>{
  assert.match(client,/export async function completeWorkshopWork/);
  assert.match(client,/workshopRpc\('complete_workshop_work',\{payload,idempotency_key:key\}\)/);
  assert.match(client,/orderId:string;expectedVersion:number;note\?:string/);
  assert.match(client,/INVALID_WORK_COMPLETION/);
});
