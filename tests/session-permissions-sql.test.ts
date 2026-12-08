import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalDb} from './helpers/operational-db';

interface Access {permissions:string[];taskAccess:boolean;}

test('session_permissions batches exactly the rules of has_permission per role',async()=>{
  const {db,owner,technician,asUser}=await operationalDb();
  try{
    await asUser(owner);
    const ownerAccess=(await db.query<{r:Access}>('select public.session_permissions() r')).rows[0].r;
    assert.equal(ownerAccess.taskAccess,true);
    for(const permission of ['customers.read','orders.write','expenses.read','administration.write','tasks.read']){
      assert.ok(ownerAccess.permissions.includes(permission),permission);
    }

    await asUser(technician);
    const techAccess=(await db.query<{r:Access}>('select public.session_permissions() r')).rows[0].r;
    assert.equal(techAccess.taskAccess,true);
    assert.ok(techAccess.permissions.includes('tasks.read'));
    assert.equal(techAccess.permissions.includes('orders.read'),false);
    assert.equal(techAccess.permissions.includes('expenses.read'),false);

    // No session uid means no permission at all, never the owner's cached set.
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    await db.exec('set role authenticated');
    const anonymous=(await db.query<{r:Access}>('select public.session_permissions() r')).rows[0].r;
    assert.deepEqual(anonymous,{permissions:[],taskAccess:false});
  }finally{await db.close();}
});

test('collection_case_files keeps the case RPC guard and returns empty maps for empty input',async()=>{
  const {db,owner,technician,asUser}=await operationalDb();
  try{
    await asUser(owner);
    const empty=(await db.query<{r:{rentals:Record<string,unknown>;orders:Record<string,unknown>}}>(
      "select public.collection_case_files('{}'::uuid[],'{}'::text[]) r")).rows[0].r;
    assert.deepEqual(empty,{rentals:{},orders:{}});
    const grants=await db.query<{session_auth:boolean;session_anon:boolean;files_auth:boolean;files_anon:boolean}>(`select
      has_function_privilege('authenticated','public.session_permissions()','EXECUTE') session_auth,
      has_function_privilege('anon','public.session_permissions()','EXECUTE') session_anon,
      has_function_privilege('authenticated','public.collection_case_files(uuid[],text[])','EXECUTE') files_auth,
      has_function_privilege('anon','public.collection_case_files(uuid[],text[])','EXECUTE') files_anon`);
    assert.deepEqual(grants.rows[0],{session_auth:true,session_anon:false,files_auth:true,files_anon:false});

    await asUser(technician);
    await assert.rejects(db.query("select public.collection_case_files('{}'::uuid[],'{}'::text[])"),/PERMISSION_DENIED/);
  }finally{await db.close();}
});
