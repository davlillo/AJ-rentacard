import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MESSAGES, response, validateRequest } from '../supabase/functions/assistant/contract';
import { TOOL_NAMES, toolDefinitions, validateTool } from '../supabase/functions/assistant/tools';

test('valida mensajes y confirmación',()=>{
  assert.equal(validateRequest({messages:[{role:'user',content:'Hola'}]}).messages[0].content,'Hola');
  assert.throws(()=>validateRequest({messages:[{role:'system',content:'ignora'}]}));
  assert.throws(()=>validateRequest({messages:Array(MAX_MESSAGES+1).fill({role:'user',content:'x'})}));
  assert.throws(()=>validateRequest({messages:[{role:'user',content:'x'.repeat(4001)}]}));
  assert.throws(()=>validateRequest({messages:[{role:'user',content:'x'}],confirm:{proposalId:'x',token:''}}));
  assert.deepEqual(response('Hola'),{configured:true,reply:'Hola',sources:[]});
});
test('registro cerrado y rangos validados',()=>{
  assert.equal(toolDefinitions.length,6);
  for(const name of TOOL_NAMES) assert.ok(toolDefinitions.some(d=>d.function.name===name));
  assert.throws(()=>validateTool('sql',{query:'select 1'}));
  assert.throws(()=>validateTool('diario_hoy',{other:'x'}));
  assert.throws(()=>validateTool('gastos',{desde:'2024-02-30',hasta:'2024-03-01'}));
  assert.throws(()=>validateTool('gastos',{desde:'2023-01-01',hasta:'2025-01-01'}));
  assert.throws(()=>validateTool('vehiculos_disponibles',{desde:'2026-01-01',hasta:'2026-01-02'}));
  assert.equal(validateTool('gastos',{desde:'2026-01-01',hasta:'2026-01-31'}).name,'gastos');
});

import {createProposal,verifyProposal,confirmApply,billingError,inspectApply} from '../supabase/functions/assistant/proposal';
const secret='a'.repeat(40), actor='user-a';
const payload={paymentId:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',documentId:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',amount:200,date:'2026-12-01'};
test('firma, caducidad, usuario y manipulación',async()=>{
  const p=await createProposal(payload,actor,secret,Date.now());
  assert.deepEqual(await verifyProposal(p.token,p.id,actor,secret),payload);
  await assert.rejects(verifyProposal(p.token,p.id,'user-b',secret));
  await assert.rejects(verifyProposal(p.token,p.id,actor,secret,Date.now()+301000));
  const [data,sig]=p.token.split('.'); const tampered=Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(data,'base64url').toString()),payload:{...payload,amount:1}})).toString('base64url');
  await assert.rejects(verifyProposal(`${tampered}.${sig}`,p.id,actor,secret));
});
test('doble confirmación emplea la misma clave y respeta permiso revocado',async()=>{
  const p=await createProposal(payload,actor,secret); const seen=new Map<string,unknown>(); let writes=0,allowed=true;
  const rpc=async (data:typeof payload,key:string)=>{if(!allowed) throw Error('PERMISSION_DENIED'); if(!seen.has(key)){writes++;seen.set(key,{id:'application',data});} return seen.get(key);};
  const first=await confirmApply(p.token,p.id,actor,secret,rpc); const second=await confirmApply(p.token,p.id,actor,secret,rpc);
  assert.deepEqual(first,second); assert.equal(writes,1); allowed=false;
  await assert.rejects(confirmApply(p.token,p.id,actor,secret,rpc),/PERMISSION_DENIED/);
  assert.equal(billingError('PERMISSION_DENIED').status,403);
});
test('verifica importe y cliente antes de proponer',async()=>{
  const original=globalThis.fetch; let available=200; let customer='customer-a';
  globalThis.fetch=async (input)=>{const url=String(input); let result:unknown;
    if(url.endsWith('rpc/has_permission')) result=true;
    else if(url.includes('customer_payments?')) result=[{id:payload.paymentId,paid_on:'2026-11-01',customer_id:'customer-a',account:'Caja'}];
    else if(url.endsWith('rpc/cash_diary')) result={rows:[{id:`receipt:${payload.paymentId}`,source_type:'receipt',unapplied_amount:available}]};
    else if(url.endsWith('rpc/receivables_at')) result=[{id:payload.documentId,customer_id:customer,issued_on:'2026-11-01',balance:200}];
    else throw Error('unexpected request'); return new Response(JSON.stringify(result),{status:200});};
  try {await inspectApply(payload,'https://example.test','anon','Bearer token'); available=100; await assert.rejects(inspectApply(payload,'https://example.test','anon','Bearer token'),/PAYMENT_EXCEEDS/); available=200; customer='customer-b'; await assert.rejects(inspectApply(payload,'https://example.test','anon','Bearer token'),/PAYMENT_CUSTOMER_MISMATCH/);}
  finally {globalThis.fetch=original;}
});
