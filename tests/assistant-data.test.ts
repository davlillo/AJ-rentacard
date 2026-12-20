import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DATASETS,customerFile,fleetResults,queryData,readAll,rentalFile,vehicleFile,type Names} from '../supabase/functions/assistant/data-tools';
import {calculate} from '../supabase/functions/assistant/calculate';
import {SYSTEM_GUIDE} from '../supabase/functions/assistant/guide';
import {accountBalances,validateTool} from '../supabase/functions/assistant/tools';

type Row=Record<string,unknown>;
const names:Names={customers:new Map([['c1','Ana Martínez'],['c2','Luis Pérez']]),vehicles:new Map([['v1','Nissan Versa P100-001'],['v2','Kia Rio P200-002']]),
  orders:new Map([['OT-1',{id:'OT-1',service:'Frenos',customer_id:'c1',vehicle_id:'v1'}]]),rentals:new Map([['r1','ALQ-00001 · P200-002 · Ana Martínez']]),people:new Map()};
const payments=[{id:'1',paid_on:'2026-11-30',amount:0.1,method:'Efectivo',customer_id:'c1'},{id:'2',paid_on:'2026-12-01',amount:0.2,method:'Efectivo',customer_id:'c1'},{id:'3',paid_on:'2026-12-05',amount:'50.00',method:'Tarjeta',customer_id:'c2'}];
const reads=(tables:Record<string,Row[]>,rpc:Record<string,unknown>={})=>({paths:[] as string[],
  async get(path:string){this.paths.push(path);const rows=tables[path.split('?')[0]];if(!rows)throw new Error('sin permiso');return rows;},
  async rpc<T>(name:string){return rpc[name] as T;}});
const query=async(args:object,tables:Record<string,Row[]>={customer_payments:payments})=>queryData(reads(tables),async()=>names,args);

test('a free question counts, adds in exact cents and groups by month or by customer',async()=>{
  const all=await query({lista:'cobros',medir:'importe',filtros:[{campo:'medio',condicion:'igual',valor:'efectivo'}]});
  assert.deepEqual([(all.total as Row).cantidad,(all.total as Row).suma],[2,0.3]);
  const months=await query({lista:'cobros',medir:'importe',agrupar_por:'mes',ascendente:true});
  assert.deepEqual((months.grupos as Row[]).map(group=>[group.grupo,group.suma]),[['2026-11',0.1],['2026-12',50.2]]);
  const best=await query({lista:'cobros',medir:'importe',agrupar_por:'cliente',limite:1});
  assert.equal((best.grupos as Row[])[0].grupo,'Luis Pérez');assert.match(String(best.aviso),/1 de 2/);
  const december=await query({lista:'cobros',desde:'2026-12-01',hasta:'2026-12-31',texto:'martinez'});assert.equal((december.filas as Row[]).length,1);
});
test('weeks start on Monday and numbers are compared as numbers',async()=>{
  const weeks=await query({lista:'cobros',agrupar_por:'semana',ascendente:true});
  assert.deepEqual((weeks.grupos as Row[]).map(group=>[group.grupo,group.cantidad]),[['Semana del 2026-11-30',3]]);
  const large=await query({lista:'cobros',filtros:[{campo:'importe',condicion:'mayor_o_igual',valor:'9'}]});assert.equal((large.total as Row).cantidad,1);
});
test('a wrong field explains which ones exist, and nothing outside the catalogue is read',async()=>{
  assert.match(String((await query({lista:'cobros',medir:'monto'})).error),/Campos: fecha, folio, cliente, importe/);
  assert.match(String((await query({lista:'user_roles'})).error),/Lista desconocida/);assert.match(String((await query({lista:'constructor'})).error),/Lista desconocida/);
  assert.match(String((await query({lista:'cobros',desde:'ayer'})).error),/AAAA-MM-DD/);
  for(const set of Object.values(DATASETS))assert.ok(Object.hasOwn(set.columns,'fecha'));
});
test('a reference made by the system is not told as an invoice',async()=>{
  const spent=await query({lista:'gastos',ascendente:true},{expenses:[{id:'1',date:'2026-12-01',support:'Sin factura · 05a4123b'},{id:'2',date:'2026-12-02',support:'F-20'}]});
  assert.deepEqual((spent.filas as Row[]).map(row=>row.comprobante),[undefined,'F-20']);
});
test('every page is read before adding, and an incomplete reading is told',async()=>{
  const page=Array.from({length:1000},(_,index)=>({id:index}));let calls=0;
  const paged=await readAll({get:async()=>++calls<3?page:page.slice(0,5),rpc:async()=>{throw new Error();}},'expenses?select=*');
  assert.equal(paged.rows.length,2005);assert.equal(paged.complete,true);
  const endless=await readAll({get:async()=>page,rpc:async()=>{throw new Error();}},'expenses?select=*');assert.equal(endless.complete,false);
});
test('the file of a customer includes the record joined to it and asks when there are several',async()=>{
  const customers=[{id:'c1',name:'Ana Martínez',phone:'7000-1234'},{id:'c9',name:'Ana M.',merged_into:'c1'},{id:'c2',name:'Anabel Ruiz'}];
  const source=reads({customers,work_orders:[],reservations:[]});let asked:string[]=[];
  const file=await customerFile(source,names,'70001234',async ids=>{asked=[...ids];return {total_que_deben:0};});
  assert.equal((file.cliente as Row).nombre,'Ana Martínez');assert.deepEqual(asked,['c1','c9']);assert.match(String(file.cobros),/permiso/);
  assert.ok(source.paths.some(path=>path.includes('customer_id=in.(c1,c9)')));
  assert.equal((await customerFile(source,names,'ana',async()=>({}))).varios instanceof Array,true);assert.match(String((await customerFile(source,names,'Pedro',async()=>({}))).error),/No encontré/);
});
test('the file of a vehicle is found by plate or by model, with what it has left',async()=>{
  const source=reads({vehicles:[{id:'v1',plate:'P100-001'},{id:'v2',plate:'P200-002'}],work_orders:[],reservations:[],vehicle_commitments:[],expenses:[]},{vehicle_contribution:{billedIncome:300,actualDirectCost:120.5,contribution:179.5}});
  for(const wanted of ['p100001','versa'])assert.equal(((await vehicleFile(source,names,wanted,'2026-12-20')).vehiculo as Row).placa,'P100-001');
  const fleet=await fleetResults(source,names,'2026-01-01','2026-12-31');assert.deepEqual(fleet.totales,{facturado:600,costos_directos:241,resultado:359});
});
test('the file of a rental needs its folio',async()=>{
  assert.match(String((await rentalFile(reads({}),names,'P200-002',async()=>({}))).error),/folio/);
  const file=await rentalFile(reads({reservations:[{id:'r1',folio_number:1,starts_at:'2026-12-01T15:00:00Z',ends_at:'2026-12-04T15:00:00Z',vehicle_id:'v2',customer_id:'c1'}]},{reservation_payment_status:'Pagado'}),names,'ALQ-00001',async()=>({}));
  assert.equal((file.alquiler as Row).dias,3);assert.equal(file.estado_de_pago,'Pagado');
});
test('the guide names the same buttons as the manual',async()=>{
  const {readFile}=await import('node:fs/promises');const manual=(await readFile(new URL('../docs/manual/MANUAL_DE_USUARIO.html',import.meta.url),'utf8')).replace(/<[^>]+>/g,'').replace(/\s+/g,' ');
  for(const button of ['Nueva entrada','Registrar decisión','Cambiar el presupuesto','Decidir después','Cambiar relación','Repartir','Marcar trabajo terminado','Emitir importe a cobrar','Registrar anticipo','Entregar vehículo','Dejar disponible','Ampliar la fecha de devolución','Iniciar devolución','Liberar vehículo','Devolver dinero','Exportar Excel']){
    assert.ok(SYSTEM_GUIDE.includes(button),button);assert.ok(manual.includes(button),`manual: ${button}`);}
  assert.equal(validateTool('ficha_cliente',{cliente:'Ana'}).name,'ficha_cliente');assert.throws(()=>validateTool('ficha_cliente',{cliente:'a'}));
});
test('the calculator respects the order, percentages and thousands, and runs nothing else',()=>{
  assert.equal(calculate('(1,360 - 935) / 1360 * 100'),31.25);assert.equal(calculate('$1360 × 10%'),136);assert.equal(calculate('0.1+0.2'),0.3);assert.equal(calculate('-2*-(3+1)'),8);
  for(const wrong of ['1/0','2+','(1+2','process.exit()','1 2+','','1**2'])assert.throws(()=>calculate(wrong),Error,wrong);
});
test('the balance of an account starts at its opening and tells what is missing',async()=>{
  const diary=(body:{account_filter:string|null;from_date:string}):Row=>body.account_filter===null?{accounts:['Caja','Banco','Tarjeta'],unassignedRefunds:1}
    :body.account_filter==='Caja'?{hasOpening:true,opening:{amount:1000,date:'2026-12-01'},balanceAfter:null,netMovement:body.from_date==='2026-12-01'?-15.75:0}
    :body.account_filter==='Banco'?{hasOpening:true,opening:{amount:300,date:'2026-12-01'},balanceAfter:450.5}:{hasOpening:false,opening:null,netMovement:-20};
  const result=await accountBalances({get:async()=>[],rpc:async<T>(_name:string,body:unknown)=>diary(body as {account_filter:string|null;from_date:string}) as T},'2026-12-20');
  assert.deepEqual((result.cuentas as Row[]).map(row=>row.saldo),[984.25,450.5,null]);assert.equal(result.total,1434.75);assert.match(String(result.aviso),/1 devolución/);
});
