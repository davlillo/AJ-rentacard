import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';

const PRELUDE=`create role anon;create role authenticated;create role service_role;create schema auth;
  create table auth.users(id uuid primary key,email varchar(255));
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth,public to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`;
const read=(path:string)=>readFileSync(path,'utf8');
const migrations=()=>readdirSync('supabase/migrations').filter(file=>file.endsWith('.sql')).sort().map(file=>read('supabase/migrations/'+file));
const OWN_FUNCTIONS=`from pg_proc p where p.pronamespace::regnamespace::text in('public','private')
  and not exists(select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')`;
// The deploy schema leaves out, on purpose, the tables that only keep what a rollback needs.
const ROLLBACK_TABLE=`~ '(_backups?|_functions|_constraints)$'`;
const QUERIES=[
  `select 'function '||p.oid::regprocedure k,pg_get_functiondef(p.oid) v ${OWN_FUNCTIONS}`,
  `select 'execute '||p.oid::regprocedure k,has_function_privilege('anon',p.oid,'execute')||' '||has_function_privilege('authenticated',p.oid,'execute') v ${OWN_FUNCTIONS}`,
  `select 'column '||table_schema||'.'||table_name||'.'||column_name k,data_type||' '||is_nullable||' '||coalesce(column_default,'') v
    from information_schema.columns where table_schema in('public','private') and not table_name ${ROLLBACK_TABLE}`,
  // A dump groups the same conditions with other parentheses, so they are not compared.
  `select 'constraint '||conrelid::regclass||' '||conname k,translate(pg_get_constraintdef(oid),'()','') v from pg_constraint
    where connamespace::regnamespace::text in('public','private') and not conrelid::regclass::text ${ROLLBACK_TABLE}`,
  `select 'trigger '||tgrelid::regclass||' '||tgname k,pg_get_triggerdef(oid) v from pg_trigger where not tgisinternal`,
  `select 'policy '||tablename||' '||policyname k,cmd||coalesce(qual,'')||coalesce(with_check,'') v from pg_policies`,
];

async function describeSchema(scripts:string[]):Promise<Map<string,string>>{
  const db=await PGlite.create({extensions:{btree_gist}});
  await db.exec(PRELUDE);for(const script of scripts)await db.exec(script);
  await db.exec('set search_path to public');
  const rows=(await Promise.all(QUERIES.map(query=>db.query<{k:string;v:string}>(query)))).flatMap(result=>result.rows);
  await db.close();
  return new Map(rows.map(row=>[row.k,row.v.replace(/\r/g,'')]));
}

test('installing the deploy files gives the same database as every migration',async()=>{
  const expected=await describeSchema(migrations());
  const deployed=await describeSchema([read('supabase/deploy/aj-esquema.sql'),read('supabase/deploy/aj-actualizacion.sql')]);
  const different=[...new Set([...expected.keys(),...deployed.keys()])].filter(key=>expected.get(key)!==deployed.get(key));
  assert.deepEqual(different,[],'run: node scripts/build-deploy-update.mjs');
});
