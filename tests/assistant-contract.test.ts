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
  assert.equal(toolDefinitions.length,TOOL_NAMES.length);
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


test('alquileres activos se consultan por estado de entrega y devuelven datos humanos',async()=>{
  const original=globalThis.fetch; let requested='';
  globalThis.fetch=async(input)=>{requested=String(input); return new Response(JSON.stringify([{folio_number:22,starts_at:'2026-12-01',ends_at:'2026-12-10',rental_state:'Entregado',customer_snapshot:{name:'Ana',id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'},vehicle_snapshot:{plate:'P123',brand:'Toyota',model:'Yaris'}}]));};
  try { const {runTool}=await import('../supabase/functions/assistant/tools'); const result=await runTool('alquileres_activos',{},'https://example.test','anon','Bearer test'); assert.match(requested,/rental_state=eq.Entregado/); assert.deepEqual(result,[{folio:'ALQ-00022',cliente:'Ana',placa:'P123',marca:'Toyota',modelo:'Yaris',desde:'2026-12-01',hasta:'2026-12-10',estado:'Entregado'}]); } finally {globalThis.fetch=original;}
});


test('oculta UUIDs y claves internas en resultados para el modelo',async()=>{
 const {humanData}=await import('../supabase/functions/assistant/openrouter');
 const result=humanData({id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',customer_id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',nota:'ver aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',folio:42});
 assert.deepEqual(result,{nota:'ver [identificador oculto]',folio:42});
});


test('valida documentos AJ y rechaza HTML, controles, excesos y contratos',async()=>{
 const {validateDocument}=await import('../supabase/functions/assistant/contract');
 const valid={title:'Estado de cuenta',reference:'Cliente: Ana',sections:[{heading:'Saldo',lines:['Saldo: $10']}],createdAt:'2026-12-08T00:00:00Z'};
 assert.equal(validateDocument(valid).title,'Estado de cuenta');
 assert.throws(()=>validateDocument({...valid,title:'<b>hola</b>'}));
 assert.throws(()=>validateDocument({...valid,title:'Contrato'}));
 assert.throws(()=>validateDocument({...valid,title:'Hola\u0000'}));
 assert.throws(()=>validateDocument({...valid,sections:Array(11).fill(valid.sections[0])}));
 assert.throws(()=>validateDocument({...valid,sections:[{heading:'x',lines:Array(31).fill('x')}]}));
});


test('cobro atómico aplica una vez y rechaza solicitudes inválidas',async()=>{
 const {operationalDb}=await import('./helpers/operational-db');
 const {db,command,rpc}=await operationalDb();
 try {
   const day=(await db.query<{d:string}>("select (now() at time zone 'America/El_Salvador')::date::text AS d")).rows[0].d;
   const customer=await command<{id:string}>('execute_command','create_customer',{name:'Cliente de prueba',phone:'78901922',type:'Personal'});
   const car=await command<{id:string}>('execute_command','create_vehicle',{plate:'TEST-COLL',brand:'Prueba',model:'Auto',year:2026,category:'Sedán',color:'Blanco',daily:50,km:0,ownership:'Propio'});
   const booking=await command<{id:string}>('execute_reservation_command','create',{vehicleId:car.id,customerId:customer.id,startsAt:'2030-02-01T12:00:00Z',endsAt:'2030-02-11T12:00:00Z',dailyRate:'50',cleaningMinutes:0});
   const document=await command<{id:string}>('execute_billing_command','issue',{reservationId:booking.id,description:'Cargo',amount:'100',date:day,dueOn:day});
   const payload={customerId:customer.id,documentId:document.id,amount:40,date:day,method:'Efectivo',account:'Caja real'};
   const call=(p:object,key=crypto.randomUUID())=>rpc<{balance:number}>('assistant_apply_collection',{payload:JSON.stringify(p),idempotency_key:key});
   const key=crypto.randomUUID(); const result=await call(payload,key);assert.equal(Number(result.balance),60);assert.deepEqual(await call(payload,key),result);
   await assert.rejects(call({...payload,amount:61}),/PAYMENT_EXCEEDS_AVAILABLE_BALANCE/);
   await assert.rejects(call({...payload,account:''}),/INVALID_COLLECTION/);
   const other=await command<{id:string}>('execute_command','create_customer',{name:'Otro cliente',phone:'78901923',type:'Personal'});
   await assert.rejects(call({...payload,customerId:other.id}),/PAYMENT_CUSTOMER_MISMATCH/);
   assert.equal((await db.query('select * from public.customer_payments')).rows.length,1);
   assert.equal((await db.query('select * from public.payment_applications')).rows.length,1);
   await db.exec('reset role');
   await db.exec(`create function public.fail_application_test() returns trigger language plpgsql as $$begin raise exception 'TEST_APPLY_FAILURE'; end$$; create trigger fail_application_test before insert on public.payment_applications for each row execute function public.fail_application_test(); set role authenticated`);
   await assert.rejects(call({...payload,amount:10}),/TEST_APPLY_FAILURE/);
   assert.equal((await db.query('select * from public.customer_payments')).rows.length,1);
   assert.equal((await db.query('select * from public.payment_applications')).rows.length,1);
 } finally {await db.close();}
});

test('propuesta de cobro nuevo protege firma y valida cuenta',async()=>{
 const {createCollectionProposal,verifyCollectionProposal,validateCollection}=await import('../supabase/functions/assistant/proposal');
 const value={documentId:payload.documentId,customerId:payload.paymentId,amount:12,date:'2026-12-01',method:'Efectivo',account:'Caja'};
 const proposal=await createCollectionProposal(value,actor,secret);
 assert.deepEqual(await verifyCollectionProposal(proposal.token,proposal.id,actor,secret),value);
 await assert.rejects(verifyCollectionProposal(proposal.token+'x',proposal.id,actor,secret));
 assert.throws(()=>validateCollection({...value,account:' '}));
});

test('resuelve folio a identificador interno sin enviarlo al modelo y propone cobro',async()=>{
 const {chat}=await import('../supabase/functions/assistant/openrouter');
 const original=globalThis.fetch; let calls=0; const providerBodies:string[]=[];
 const customerId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const row={id:payload.documentId,customer_id:customerId,current_customer_id:customerId,folio_number:42,customer_snapshot:{name:'Ana'},issued_on:'2026-01-01',balance:100,amount:100};
 globalThis.fetch=async(input,init)=>{const url=String(input);
  if(url.includes('openrouter.ai')) {providerBodies.push(String(init?.body));calls++;const tool=calls===1?{name:'documentos',arguments:'{}'}:{name:'proponer_cobro',arguments:JSON.stringify({documentoFolio:'42',amount:25,method:'Efectivo',date:'2026-12-01',account:'Caja'})};return new Response(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:`call-${calls}`,type:'function',function:tool}]}}]}));}
  if(url.endsWith('/rpc/receivables_at')) return new Response(JSON.stringify([row]));
  if(url.endsWith('/rpc/has_permission')) return new Response('true');
  throw Error(`unexpected request ${url}`);
 };
 try {const result=await chat([{role:'user',content:'Cobrá $25 del documento 42 en Caja'}],'key','model','https://example.test','anon','Bearer x',actor,secret);assert.ok(result.proposal);assert.match(JSON.stringify(result.proposal?.fields),/Ana/);assert.doesNotMatch(providerBodies[1],new RegExp(payload.documentId));assert.ok(result.sources.some(x=>x.href==='/cobros/'));}
 finally {globalThis.fetch=original;}
});

test('entrega documento AJ validado a partir de herramienta y añade fuente',async()=>{
 const {chat}=await import('../supabase/functions/assistant/openrouter');const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(input)=>{if(String(input).includes('openrouter.ai')) {calls++;const fn=calls===1?{name:'inventario',arguments:'{}'}:{name:'crear_documento',arguments:JSON.stringify({title:'Reporte de inventario',reference:'Existencias',sections:[{heading:'Inventario',lines:['Filtro: 3 unidades']}]})};return new Response(JSON.stringify({choices:[{message:{tool_calls:[{id:`call-${calls}`,function:fn}]}}]}));}return new Response(JSON.stringify([{sku:'F',name:'Filtro',unit:'unidad',quantity:3}]));};
 try {const result=await chat([{role:'user',content:'Genera reporte de inventario'}],'key','model','https://example.test','anon','Bearer x',actor,secret);assert.equal(result.document?.title,'Reporte de inventario');assert.equal(result.sources[0].href,'/inventario/');}
 finally {globalThis.fetch=original;}
});

test('taller por folio y resumen calculan datos acotados',async()=>{
 const {runTool}=await import('../supabase/functions/assistant/tools'); const original=globalThis.fetch;
 globalThis.fetch=async(input)=>{const url=String(input); let rows:unknown[]=[];
  if(url.includes('work_orders?') && url.includes('id=eq.')) rows=[{id:'OT-44',status:'Diagnóstico'}];
  else if(url.includes('workshop_tasks?')) rows=[{description:'Revisión',status:'Pendiente'}];
  else if(url.includes('workshop_costs?')) rows=[{description:'Repuesto',amount:12}];
  else if(url.includes('estimate_versions?')) rows=[{folio_number:2,revision:1,status:'Borrador',snapshot:{total:30}}];
  else if(url.includes('cash_diary')) return new Response(JSON.stringify({rows:[{inflow:100,outflow:0},{inflow:0,outflow:20}]}));
  else if(url.includes('budget_execution')) rows=[{orderId:'OT-44',status:'Diagnóstico',internal:false,price:null}];
  else if(url.includes('customer_payments?')) rows=[{amount:100}];
  else if(url.includes('expenses?')) rows=[{amount:20}];
  else if(url.includes('receivables_at')) rows=[{balance:40}];
  else if(url.includes('work_orders?')) rows=[{status:'Diagnóstico'}];
  else if(url.includes('vehicles?')) rows=[{status:'Disponible'}];
  else if(url.includes('stock_items?')) rows=[{quantity:0}];
  else throw Error(`unexpected ${url}`); return new Response(JSON.stringify(rows));};
 try {const detail=await runTool('taller_orden',{folio:'OT-44'},'https://example.test','anon','Bearer x') as {tareas:unknown[]};assert.equal(detail.tareas.length,1);assert.throws(()=>validateTool('taller_orden',{folio:'OT-1&select=*'}));const summary=await runTool('resumen_negocio',{desde:'2026-12-01',hasta:'2026-12-31'},'https://example.test','anon','Bearer x') as {dinero:{entro:number;salio:number};por_cobrar_emitido:number;ordenes_abiertas:number};assert.deepEqual([summary.dinero.entro,summary.dinero.salio,summary.por_cobrar_emitido,summary.ordenes_abiertas],[100,20,40,1]);}
 finally {globalThis.fetch=original;}
});
