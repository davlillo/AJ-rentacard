import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadSessionAccess,sessionPermissionKeys} from '../src/lib/supabase/access';

type RpcReply={data:unknown;error:{code?:string;message?:string}|null};
const client=(handler:(name:string,args?:Record<string,unknown>)=>RpcReply)=>({
  rpc:(name:string,args?:Record<string,unknown>)=>Promise.resolve(handler(name,args)),
});

test('the session permissions arrive in one request and are sorted',async()=>{
  let calls=0;
  const access=await loadSessionAccess(client(name=>{
    calls++;assert.equal(name,'session_permissions');
    return{data:{permissions:['orders.write','customers.read','orders.write'],taskAccess:true},error:null};
  }));
  assert.equal(calls,1);
  assert.deepEqual(access,{permissions:['customers.read','orders.write'],taskAccess:true});
});

test('a database without the batch migration falls back to the same per-permission rules',async()=>{
  const seen:string[]=[];
  const access=await loadSessionAccess(client((name,args)=>{
    seen.push(name==='has_permission'?String(args?.permission):name);
    if(name==='session_permissions')return{data:null,error:{code:'PGRST202',message:'Could not find the function public.session_permissions in the schema cache'}};
    if(name==='has_task_access')return{data:true,error:null};
    return{data:args?.permission!=='administration.write',error:null};
  }));
  assert.equal(seen.filter(name=>name==='session_permissions').length,1);
  assert.equal(seen.filter(name=>name==='has_task_access').length,1);
  assert.equal(seen.filter(name=>name!=='session_permissions'&&name!=='has_task_access').length,sessionPermissionKeys.length-1);
  assert.equal(access.taskAccess,true);
  assert.ok(access.permissions.includes('tasks.read'));
  assert.equal(access.permissions.includes('administration.write'),false);
  assert.deepEqual(access.permissions,[...access.permissions].sort());
});

test('a transient batch failure also falls back instead of blocking the workspace',async()=>{
  const access=await loadSessionAccess(client((name,args)=>{
    if(name==='session_permissions')return{data:null,error:{code:'',message:'Failed to fetch'}};
    if(name==='has_task_access')return{data:true,error:null};
    return{data:true,error:null};
  }));
  assert.ok(access.permissions.includes('orders.read'));
  assert.ok(access.permissions.includes('tasks.read'));
});

test('a real permission failure is visible and never silently grants access',async()=>{
  await assert.rejects(loadSessionAccess(client(()=>({data:null,error:{code:'XX000',message:'boom'}}))),
    /No se pudieron cargar los permisos de la sesión/);
  await assert.rejects(loadSessionAccess(client(()=>({data:{permissions:'not-an-array'},error:null}))),
    /permisos ilegibles/);
});

test('the shared refresh batches permissions and caches the workspace per user',()=>{
  const hook=readFileSync('src/hooks/use-business.tsx','utf8');
  assert.ok(hook.includes('loadSessionAccess()'));
  assert.ok(hook.includes('createCachedLoader(loadBusiness,BUSINESS_TTL_MS)'));
  assert.ok(hook.includes('businessLoader.load(userId,{force})'));
  assert.ok(hook.includes('loadWorkspace(session.user.id,false)'));
  assert.ok(hook.includes('loadWorkspace(userId,true)'));
  assert.ok(hook.includes('token===dataRequest.current'));
  assert.ok(hook.includes('businessLoader.clear()'));
  assert.ok(hook.includes('samePermissions(current,access.permissions)?current:access.permissions'));
  assert.ok(hook.includes('if(first)setChecking(true)'));
  // The eleven per-permission calls no longer live in the hook nor in the poll body.
  assert.equal(hook.includes('available.map'),false);
  assert.equal(hook.includes("rpc('has_permission'"),false);
  assert.ok(hook.includes('const BUSINESS_TTL_MS = 60000;'));
});

test('the batch RPC keeps the existing authorization rules and only adds reads',()=>{
  const migration=readFileSync('supabase/migrations/20261202000200_session_permissions.sql','utf8');
  assert.ok(migration.includes('create or replace function public.session_permissions()'));
  assert.ok(migration.includes('create or replace function public.collection_case_files'));
  assert.ok(migration.includes('security definer'));
  assert.ok(migration.includes('public.has_permission(permission)'));
  assert.ok(migration.includes("public.has_permission('expenses.read')"));
  assert.ok(migration.includes('auth.uid()'));
  assert.ok(migration.includes('public.rental_case_file(booking)'));
  assert.ok(migration.includes('public.vehicle_case_file(car,order_id)'));
  assert.ok(migration.includes('revoke all on function public.session_permissions() from public,anon'));
  assert.ok(migration.includes('grant execute on function public.collection_case_files(uuid[],text[]) to authenticated'));
  assert.ok(readFileSync('supabase/rollback/20261202000200_session_permissions.sql','utf8')
    .includes('drop function if exists public.session_permissions()'));
});

test('Cobros loads the visible cards in one authorized batch instead of one request per card',()=>{
  const billing=readFileSync('src/components/templates/operational-billing.tsx','utf8');
  assert.ok(billing.includes('loadCollectionCaseFiles(rentalIds,orderIds)'));
  assert.equal(billing.includes('loadRentalCase('),false);
  assert.equal(billing.includes('loadCase('),false);
  assert.equal(billing.includes('page.items.map(async'),false);
  assert.ok(billing.includes('const reloadAfterChange=useCallback(async()=>{await Promise.all([reload(),refresh()]);}'));
  assert.ok(billing.includes('onChange={reloadAfterChange}'));
  const cases=readFileSync('src/lib/supabase/cases.ts','utf8');
  assert.ok(cases.includes("rpc('collection_case_files'"));
  assert.ok(cases.includes("error.code!=='PGRST202'&&error.code!=='42883'"));
  assert.ok(cases.includes('loadRentalCase(id)'));
  assert.ok(cases.includes('findOrderVehicle(id)'));
});
