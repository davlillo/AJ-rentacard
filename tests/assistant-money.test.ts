import {jobState} from '../src/controladores/job-state';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {jobStateOf,amountsOwed,budgetVersusActual,folioOf,jobProfits,moneyOfPeriod,moneyToReview,movements,orderIdOf,supplierDebts,type Directory} from '../supabase/functions/assistant/money-tools';
import {bounded,localMoment,validateTool} from '../supabase/functions/assistant/tools';
import {chat,fitContext} from '../supabase/functions/assistant/openrouter';
import {systemPrompt} from '../supabase/functions/assistant/prompt';
import {unseal} from '../supabase/functions/assistant/proposal';
import {validAmount,validDay} from '../supabase/functions/assistant/expense-action';

const secret='s'.repeat(40),actor='user-a',quoteId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',customerId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const cost=(over:object={})=>({id:'c1',description:'2 llantas',amount:200,date:'2026-12-19',method:'Tarjeta',account:'Tarjeta BAC',supplier:null,owed:0,group:'line',proposedPrice:null,...over});
const execution={orderId:'OT-1',service:'Llantas y puerta',status:'Diagnóstico',internal:false,quoteId,quoteFolio:4,revision:2,quoteStatus:'Aprobado',price:1360,budgeted:900,actual:744,
  supplierPending:80,billed:0,receivable:0,unbilled:1360,margin:616,projectedMargin:436,
  lines:[{index:0,description:'Llantas',kind:'material',quantity:4,price:600,planned:400,actual:200,costs:[cost()]},
    {index:1,description:'Puerta delantera',kind:'material',quantity:1,price:760,planned:500,actual:520,costs:[cost({id:'c2',description:'Puerta',amount:520,method:'Crédito',supplier:'Repuestos Centro',owed:80})]}],
  outside:[cost({id:'c3',description:'Válvulas',amount:24,group:'review'})]};
const directory:Directory={customers:new Map([[customerId,'Lucía Hernández']]),vehicles:new Map([['v1','Nissan Sentra P103-003']]),
  orders:new Map([['OT-1',{id:'OT-1',service:'Llantas y puerta',vehicle_id:'v1',customer_id:customerId}]])};
const diary={rows:[{id:'expense:EG-1',date:'2026-12-19',concept:'2 llantas',inflow:0,outflow:200,method:'Tarjeta',account:'Tarjeta BAC',area:'Taller',source_type:'expense',links:[{orderId:'OT-1',amount:200}]},
  {id:'receipt:r1',date:'2026-12-18',concept:'Recibo',inflow:80.1,outflow:0,method:'Efectivo',account:'Caja principal',area:'Taller',source_type:'receipt',unapplied_amount:80.1,customer_id:customerId},
  {id:'receipt:r2',date:'2026-12-18',concept:'Recibo',inflow:0.2,outflow:0,method:'Efectivo',account:'Caja principal',area:'Taller',source_type:'receipt',unapplied_amount:0,customer_id:customerId}]};

test('the folio the person writes finds the stored job and reads back as the screens show it',()=>{
  for(const typed of ['OT-1','ot-00001','OT 1','1'])assert.equal(orderIdOf(typed),'OT-1');
  assert.equal(orderIdOf('P103-003'),null);assert.equal(folioOf('OT','OT-12'),'OT-00012');
  assert.equal(validateTool('presupuesto_vs_gastado',{folio:'OT-00001'}).args.folio,'OT-00001');
});
test('money of a period adds up by method and account, in exact cents, and is never called profit',()=>{
  const result=moneyOfPeriod(diary,'2026-12-01','2026-12-19') as {entro:number;salio:number;movimiento_neto:number;cobros_sin_aplicar:number;por_medio_de_pago:{nombre:string;entro:number;salio:number}[];aclaracion:string};
  assert.equal(result.entro,80.3);assert.equal(result.salio,200);assert.equal(result.movimiento_neto,-119.7);assert.equal(result.cobros_sin_aplicar,80.1);
  assert.equal(result.por_medio_de_pago.find(row=>row.nombre==='Efectivo')?.entro,80.3);assert.match(result.aclaracion,/No es ganancia/);
});
test('money given back still entered through its job: it is not shown as an advance',()=>{
  const row=(over:object)=>({id:'receipt:r9',date:'2026-12-18',inflow:200,outflow:0,method:'Efectivo',account:'Caja principal',source_type:'receipt',...over});
  const areas=(over:object)=>(moneyOfPeriod({rows:[row(over)]},'2026-12-01','2026-12-19') as {por_area:{nombre:string;entro:number}[]}).por_area.map(area=>[area.nombre,area.entro]);
  assert.deepEqual(areas({unapplied_amount:0,links:[{orderId:'OT-1',amount:190}]}),[['Taller',200]]);
  assert.deepEqual(areas({unapplied_amount:50,links:[{orderId:'OT-1',amount:150}]}),[['Taller',150],['Anticipo sin asociar',50]]);
  assert.deepEqual(areas({unapplied_amount:200,links:[]}),[['Anticipo sin asociar',200]]);
});
test('movements carry the method, the account and the job, and are filtered by what the person says',()=>{
  const list=movements(diary,directory,{medio:'Tarjeta',buscar:'lucia'}) as {cantidad:number;movimientos:{trabajos:string[]}[]};
  assert.equal(list.cantidad,1);assert.match(list.movimientos[0].trabajos[0],/OT-00001 · Llantas y puerta · Nissan Sentra P103-003/);
  assert.equal((movements(diary,directory,{tipo:'Entrada'}) as {total:number}).total,80.3);
});
test('budget against spent keeps each expense in its line and tells what is outside',()=>{
  const result=budgetVersusActual(execution,directory) as {partidas:{queda:number;gastos:unknown[]}[];fuera_del_presupuesto:{situacion:string}[]};
  assert.deepEqual(result.partidas.map(line=>line.queda),[200,-20]);assert.equal(result.partidas[0].gastos.length,1);
  assert.equal(result.fuera_del_presupuesto[0].situacion,'Falta decidir a qué corresponde');
});
test('profit, supplier debt and money to review come from the same report',()=>{
  const internal={...execution,orderId:'OT-3',internal:true,price:null,actual:58,unbilled:0,supplierPending:0,lines:[],outside:[]};
  const draft={...execution,orderId:'OT-4',quoteStatus:'Borrador'};
  const totals=(jobProfits([execution,internal,draft],directory) as {totales:{trabajos_aprobados:number;falta_gastar_previsto:number;ganancia_estimada:number}}).totales;
  // $616 left after the expenses, minus the $200 of tyres the budget still foresees; a draft is not a sale.
  assert.deepEqual([totals.trabajos_aprobados,totals.falta_gastar_previsto,totals.ganancia_estimada],[1,200,416]);
  const split={...execution,lines:[...execution.lines,{...execution.lines[1],index:2}]};
  assert.equal((supplierDebts([split],directory) as {total_por_pagar:number}).total_por_pagar,80);
  const review=moneyToReview([execution,internal],[],directory) as {cantidad:number;trabajos:{gastado_de_mas:number;gastos_sin_relacionar:number}[]};
  const finished={...execution,orderId:'OT-5',status:'Control de calidad',unbilled:0,supplierPending:0,outside:[],lines:[{index:0,description:'Batería',kind:'Material',quantity:1,price:120,planned:90,actual:0,costs:[]}]};
  assert.equal((moneyToReview([finished],[],directory) as {trabajos:{terminado_sin_registrar_gasto:number}[]}).trabajos[0].terminado_sin_registrar_gasto,90);
  assert.equal(review.cantidad,1);assert.equal(review.trabajos[0].gastado_de_mas,20);assert.equal(review.trabajos[0].gastos_sin_relacionar,24);
});
test('who owes joins issued balances with work and rentals nobody issued; a pending reservation is not late',()=>{
  const rentals=[{folio:3,plate:'P1',customer:'Ana',state:'Entregado',handedOver:true,amount:120.1},{folio:4,plate:'P2',customer:'Luis',state:'Preparado',handedOver:false,amount:50}];
  const owed=amountsOwed([{saldo:30.2,dias_vencido:2}],[execution],rentals,directory) as {total_que_deben:number;vencido:number;acordado_sin_emitir:number};
  assert.equal(owed.acordado_sin_emitir,1530.1);assert.equal(owed.total_que_deben,1560.3);assert.equal(owed.vencido,30.2);
  const review=moneyToReview([],rentals,directory) as {alquileres_sin_cobrar:{alquiler:string}[]};
  assert.deepEqual(review.alquileres_sin_cobrar.map(row=>row.alquiler),['ALQ-00003 · P1 · Ana']);
});
test('a long result is shortened and says so instead of failing the answer',()=>{
  const rows=Array.from({length:400},(_,index)=>({concepto:'Movimiento de prueba '.repeat(4),index}));
  assert.match(String((bounded(rows) as {aviso:string}).aviso),/de 400/);
  assert.match(String((bounded({total:5,movimientos:rows}) as {aviso:string}).aviso),/recortada/);
  const context=[{role:'system',content:'x'},{role:'assistant',tool_calls:[{}]},{role:'tool',content:'a'.repeat(5000)},{role:'assistant',tool_calls:[{}]},{role:'tool',content:'b'.repeat(500)}];
  const fitted=fitContext(context,2000);assert.match(String(fitted[2].content),/retirada/);assert.equal(fitted[4].content,context[4].content);
});
test('the assistant knows what day it is in El Salvador',()=>{
  assert.match(systemPrompt(new Date('2026-12-20T03:00:00Z')),/19 de diciembre de 2026 \(2026-12-19\)/);
});
test('what was saved at night keeps the day of El Salvador',()=>{
  assert.equal(localMoment('2026-12-20T02:56:44.345222+00:00'),'2026-12-19');
  assert.equal(localMoment('2026-12-20T02:56:44Z',true),'2026-12-19 20:56');
  assert.equal(localMoment('infinity',true),'sin fecha final');assert.equal(localMoment(null),null);assert.equal(localMoment('2026-12-19',true),'2026-12-19');
});
test('amounts and dates are checked before a proposal exists',()=>{
  assert.equal(validAmount('$1,200.50'),1200.5);assert.equal(validAmount(0),null);assert.equal(validAmount(1.001),null);assert.equal(validAmount(-3),null);
  assert.equal(validDay('2026-12-20','2026-12-19'),null);assert.equal(validDay('','2026-12-19'),'2026-12-19');assert.equal(validDay('2026-02-30','2026-12-19'),null);
});

interface Mock {tool:string;args:object;documents?:object[];granted?:boolean;}
async function ask(text:string,{tool,args,documents=[],granted=true}:Mock){
  const original=globalThis.fetch;const provider:string[]=[],writes:string[]=[];
  globalThis.fetch=async(input,init)=>{const url=String(input);const reply=(value:unknown)=>new Response(JSON.stringify(value));
    if(url.includes('openrouter.ai')){provider.push(String(init?.body));return reply({choices:[{message:{role:'assistant',tool_calls:[{id:'t1',type:'function',function:{name:tool,arguments:JSON.stringify(args)}}]}}]});}
    if(url.endsWith('rpc/has_permission'))return reply(granted);if(url.endsWith('rpc/budget_execution'))return reply([execution]);if(url.endsWith('rpc/receivables_at'))return reply(documents);
    if(url.includes('/customers?'))return reply([{id:customerId,name:'Lucía Hernández'}]);if(url.includes('/vehicles?'))return reply([{id:'v1',plate:'P103-003',brand:'Nissan',model:'Sentra'}]);
    if(url.includes('/work_orders?'))return reply([{id:'OT-1',service:'Llantas y puerta',status:'Diagnóstico',customer_id:customerId,vehicle_id:'v1',internal_job:false}]);
    if(url.includes('/expenses?'))return reply([{account:'Tarjeta BAC',method:'Tarjeta',date:'2026-12-10'}]);if(url.includes('/customer_payments?'))return reply([]);
    writes.push(url);return reply({});};
  try{const result=await chat([{role:'user',content:text}],'key','model','https://example.test','anon','Bearer x',actor,secret);
    const opened=result.proposal?await unseal(result.proposal.token,result.proposal.id,actor,secret):undefined;
    return {result,opened:opened as {action:string;payload:Record<string,unknown>}|undefined,provider,writes};}
  finally{globalThis.fetch=original;}
}
const expense={destino:'trabajo',trabajo:'OT-1',concepto:'2 llantas traseras',importe:200,medio:'Tarjeta'};

test('an expense of a job is frozen against the exact budget line and nothing is written',async()=>{
  const {result,opened,writes}=await ask('gasté 200 en llantas con tarjeta en la OT-1',{tool:'proponer_gasto',args:{...expense,partida:'llantas'}});
  assert.equal(opened?.action,'expense');assert.deepEqual(opened?.payload.relation,{kind:'line',estimateId:quoteId,lineIndex:0});
  assert.equal(opened?.payload.account,'Tarjeta BAC');assert.equal(opened?.payload.amount,'200.00');assert.deepEqual(writes,[]);
  assert.match(result.proposal!.fields.find(field=>field.label==='Efecto')!.value,/Quedan \$0\.00/);
});
test('without a clear line the assistant asks, showing what is left in each one',async()=>{
  const {result}=await ask('gasté 200 con tarjeta en la OT-1',{tool:'proponer_gasto',args:expense});
  assert.equal(result.proposal,undefined);assert.match(result.reply,/1\. \*\*Llantas\*\* — \$200\.00 de \$400\.00/);assert.match(result.reply,/adicional/);
});
test('an extra needs the price for the customer, and credit needs the supplier and takes no cash',async()=>{
  const extra=await ask('adicional',{tool:'proponer_gasto',args:{...expense,sinPartida:'adicional'}});assert.match(extra.result.reply,/¿Cuánto se le va a cobrar/);
  const credit=await ask('a crédito',{tool:'proponer_gasto',args:{...expense,medio:'Crédito',partida:'1'}});assert.match(credit.result.reply,/proveedor/);
  const full=await ask('a crédito',{tool:'proponer_gasto',args:{...expense,medio:'Crédito',partida:'1',proveedor:'Llantas SA'}});
  assert.equal(full.opened?.payload.account,'');assert.equal(full.opened?.payload.supplier,'Llantas SA');
});
test('the method is never guessed and an unknown account is asked',async()=>{
  const method=await ask('gasté 200',{tool:'proponer_gasto',args:{...expense,medio:undefined,partida:'1'}});assert.match(method.result.reply,/¿Cómo se pagó/);
  const account=await ask('por transferencia',{tool:'proponer_gasto',args:{...expense,medio:'Transferencia',partida:'1',cuenta:'Banco Inventado'}});assert.match(account.result.reply,/¿En qué caja o cuenta/);
});
test('without permission no expense is proposed',async()=>{
  const {result}=await ask('gasté 200',{tool:'proponer_gasto',args:{...expense,partida:'1'},granted:false});
  assert.equal(result.proposal,undefined);assert.match(result.reply,/permiso/);
});
test('a payment of a job without issued amounts becomes an advance of that job, never lost',async()=>{
  const {result,opened}=await ask('me pagaron 300 en efectivo de la OT-1',{tool:'proponer_cobro',args:{trabajo:'OT-1',amount:300,method:'Efectivo'}});
  assert.equal(opened?.action,'receipt');assert.equal(opened?.payload.orderId,'OT-1');assert.equal(opened?.payload.account,'Caja principal');assert.match(result.reply,/anticipo/);
});
test('a payment above the balance is questioned instead of recorded',async()=>{
  const documents=[{id:quoteId,order_id:'OT-1',folio_number:7,customer_id:customerId,customer_snapshot:{name:'Lucía'},description:'Trabajo',balance:100,amount:100,issued_on:'2026-01-01'}];
  const over=await ask('pagaron 300',{tool:'proponer_cobro',args:{trabajo:'OT-1',amount:300,method:'Efectivo'},documents});assert.match(over.result.reply,/CAR-00007\*\* solo tiene \$100\.00/);
  const fine=await ask('pagaron 100',{tool:'proponer_cobro',args:{trabajo:'OT-1',amount:100,method:'Efectivo'},documents});assert.equal(fine.opened?.action,'collection');assert.equal(fine.opened?.payload.documentId,quoteId);
});
test('a payment known only by the customer finds the debt, and a customer without debt is told',async()=>{
  const issued=(balance:number)=>[{id:quoteId,order_id:'OT-1',folio_number:7,customer_id:customerId,customer_snapshot:{name:'Lucía Hernández'},description:'Trabajo',balance,amount:100,issued_on:'2026-01-01'}];
  const pay=(args:object,balance:number)=>ask('Lucía pagó 50',{tool:'proponer_cobro',args:{amount:50,method:'Efectivo',...args},documents:issued(balance)});
  assert.equal((await pay({cliente:'lucia'},100)).opened?.payload.documentId,quoteId);
  const paid=await pay({cliente:'lucia'},0);assert.equal(paid.result.proposal,undefined);assert.match(paid.result.reply,/Lucía Hernández\*\* no tiene ningún importe con saldo/);
  assert.match((await pay({cliente:'Pedro'},100)).result.reply,/Pedro\*\* no tiene/);
  const twice=await pay({trabajo:'OT-1'},0);assert.equal(twice.opened?.action,'receipt');assert.match(twice.result.reply,/ya está pagado por completo/);
});
test('a passing failure of the provider is retried once; the second one is reported',async()=>{
  const original=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;return calls===1?new Response('{}',{status:502}):new Response(JSON.stringify({choices:[{message:{role:'assistant',content:'Hola'}}]}));};
  try{assert.equal((await chat([{role:'user',content:'hola'}],'k','m','https://example.test','a','b',actor,secret)).reply,'Hola');assert.equal(calls,2);
    globalThis.fetch=async()=>new Response('{}',{status:429});
    await assert.rejects(chat([{role:'user',content:'hola'}],'k','m','https://example.test','a','b',actor,secret),/RATE_LIMIT/);}
  finally{globalThis.fetch=original;}
});

test('The assistant names the state of a job with the same words as the screens',()=>{
  for(const status of ['Presupuesto','Diagnóstico','En proceso','Control de calidad','Entregado'])
    for(const approved of [true,false])
      assert.equal(jobStateOf(status,approved),jobState({status,active_estimate_id:approved?'approved':null}));
});
