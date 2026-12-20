// @ts-ignore Deno requires explicit TypeScript extensions.
import {amountsOwed,budgetVersusActual,folioOf,jobLabel,jobStateOf,jobProfits,moneyOfPeriod,moneyToReview,movements,orderIdOf,plain,supplierDebts,type Directory} from './money-tools.ts';
export const TOOL_NAMES = ['dinero_periodo','movimientos','ganancia_trabajos','presupuesto_vs_gastado','proveedores_por_pagar','dinero_por_revisar','buscar','trabajos_taller','gastos','diario_hoy','cuentas_por_cobrar','vehiculos_disponibles','recibos_disponibles','alquileres_activos','reservas','vehiculos','clientes','presupuestos','documentos','pagos','inventario','esquema','cuentas_caja','taller_orden','resumen_negocio'] as const;
export type ToolName = typeof TOOL_NAMES[number];
const date = { type:'string', description:'Fecha ISO YYYY-MM-DD' };
const instant = { type:'string', description:'Fecha y hora ISO 8601 con zona horaria' };
const method={type:'string',enum:['Efectivo','Transferencia','Tarjeta']};
const definitions: Record<ToolName, {description:string; properties:Record<string,unknown>; required:string[]}> = {
  dinero_periodo:{description:'Cuánto dinero entró y salió en un período, separado por medio de pago (efectivo, transferencia, tarjeta), por cuenta y por área. Úsela para totales de cobros y gastos.',properties:{desde:date,hasta:date},required:['desde','hasta']},
  movimientos:{description:'Lista de cobros y gastos de un período con medio de pago, cuenta, cliente y trabajo. Permite filtrar por tipo, medio y texto (concepto, cliente, placa o folio).',properties:{desde:date,hasta:date,tipo:{type:'string',enum:['Entrada','Salida']},medio:method,buscar:{type:'string'}},required:['desde','hasta']},
  ganancia_trabajos:{description:'Ganancia de todos los trabajos del taller: precio acordado menos gastos registrados, lo que falta emitir y lo que se debe a proveedores.',properties:{},required:[]},
  presupuesto_vs_gastado:{description:'Presupuesto de un trabajo contra lo gastado, partida por partida, con cada gasto y los que no estaban previstos.',properties:{folio:{type:'string',description:'Folio OT del trabajo'}},required:['folio']},
  proveedores_por_pagar:{description:'Compras a crédito que todavía se deben a proveedores.',properties:{},required:[]},
  dinero_por_revisar:{description:'Dónde se puede perder dinero: trabajos aprobados y alquileres entregados sin emitir, gastos sin relacionar, gastado de más y deudas con proveedores.',properties:{},required:[]},
  buscar:{description:'Encuentra clientes, vehículos, trabajos y alquileres por nombre, placa, teléfono, modelo o servicio. Úsela primero cuando la persona no da el folio.',properties:{texto:{type:'string'}},required:['texto']},
  taller_orden:{description:'Detalle de una orden de taller por folio: tareas, etapa, costos y presupuestos',properties:{folio:{type:'string'}},required:['folio']},
  resumen_negocio:{description:'Resumen del negocio para un período',properties:{desde:date,hasta:date},required:['desde','hasta']},
  reservas:{description:'Reservas de alquiler recientes',properties:{},required:[]},
  vehiculos:{description:'Flota, propiedad y estado',properties:{},required:[]},
  clientes:{description:'Clientes registrados',properties:{},required:[]},
  presupuestos:{description:'Versiones de presupuestos de taller',properties:{},required:[]},
  documentos:{description:'Documentos emitidos y saldo pendiente',properties:{},required:[]},
  pagos:{description:'Recibos registrados recientemente',properties:{},required:[]},
  inventario:{description:'Existencias de inventario',properties:{},required:[]},
  cuentas_caja:{description:'Cuentas y cajas utilizadas en cobros, gastos y caja',properties:{},required:[]},
  esquema:{description:'Mapa de los datos disponibles para preguntas de negocio',properties:{},required:[]},
  alquileres_activos:{description:'Vehículos entregados actualmente en alquiler, con cliente y fechas',properties:{},required:[]},
  trabajos_taller:{description:'Órdenes de taller abiertas y su etapa',properties:{},required:[]},
  gastos:{description:'Gastos pagados en un período, con medio de pago, cuenta y trabajo',properties:{desde:date,hasta:date,medio:method},required:['desde','hasta']},
  diario_hoy:{description:'Movimientos de caja de hoy',properties:{},required:[]},
  cuentas_por_cobrar:{description:'Quién debe y cuánto: documentos con saldo, lo vencido y lo acordado en trabajos y alquileres que falta emitir',properties:{},required:[]},
  recibos_disponibles:{description:'Recibos existentes y su saldo sin aplicar en un período',properties:{desde:date,hasta:date},required:['desde','hasta']},
  vehiculos_disponibles:{description:'Vehículos disponibles durante un intervalo',properties:{desde:instant,hasta:instant},required:['desde','hasta']},
};
export const toolDefinitions = TOOL_NAMES.map(name => ({type:'function',function:{name,description:definitions[name].description,parameters:{type:'object',properties:definitions[name].properties,required:definitions[name].required,additionalProperties:false}}}));
export function validateTool(name: string, args: unknown): {name:ToolName; args:Record<string,string>} {
  if (!TOOL_NAMES.includes(name as ToolName) || !args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Herramienta inválida');
  const def=definitions[name as ToolName], a=args as Record<string,unknown>;
  if (Object.keys(a).some(k=>!Object.hasOwn(def.properties,k)) || def.required.some(k=>typeof a[k] !== 'string')) throw new Error('Parámetros inválidos');
  if((name==='taller_orden' || name==='presupuesto_vs_gastado') && !orderIdOf(a.folio)) throw new Error('Folio inválido');
  if (name==='buscar' && (String(a.texto).trim().length<2 || String(a.texto).length>80)) throw new Error('Texto inválido');
  for(const [key,value] of Object.entries(a)) {const allowed=(def.properties[key] as {enum?:string[]}).enum; if(typeof value!=='string' || (allowed && !allowed.includes(value))) throw new Error('Parámetros inválidos');}
  if (name === 'gastos' || name==='dinero_periodo' || name==='movimientos' || name === 'recibos_disponibles' || name === 'vehiculos_disponibles' || name === 'resumen_negocio') {
    const from=String(a.desde), to=String(a.hasta);
    const pattern=name!=='vehiculos_disponibles' ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
    const start=Date.parse(from), end=Date.parse(to);
    if (!pattern.test(from) || !pattern.test(to) || !Number.isFinite(start) || !Number.isFinite(end) || (name!=='vehiculos_disponibles' && (new Date(start).toISOString().slice(0,10)!==from || new Date(end).toISOString().slice(0,10)!==to)) || end < start || (name==='vehiculos_disponibles' && end===start) || end-start > 366*86400000) throw new Error('Rango inválido');
  }
  return {name:name as ToolName,args:a as Record<string,string>};
}
const LOCAL_DAY=new Intl.DateTimeFormat('en-CA',{timeZone:'America/El_Salvador',year:'numeric',month:'2-digit',day:'2-digit'});
export function today(): string { return LOCAL_DAY.format(new Date()); }
// The database keeps UTC: what was saved at 9 at night would be told as "tomorrow".
export function localMoment(value:unknown,withHour=false):string|null {
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
  const date=new Date(String(value ?? '')); if(Number.isNaN(date.getTime())) return value==='infinity'?'sin fecha final':null;
  return withHour?`${LOCAL_DAY.format(date)} ${new Intl.DateTimeFormat('en-GB',{timeZone:'America/El_Salvador',hour:'2-digit',minute:'2-digit'}).format(date)}`:LOCAL_DAY.format(date);
}
type Row=Record<string,unknown>;
export interface Reader {get:(path:string)=>Promise<Row[]>;rpc:<T=Row[]>(name:string,body:unknown)=>Promise<T>;}
// Every read travels with the session of the person who asks: the database decides what they may see.
export function reader(url:string,anonKey:string,authorization:string):Reader {
  async function request<T>(path:string,body?:unknown):Promise<T> {
    const res=await fetch(`${url}/rest/v1/${path}`,{method:body?'POST':'GET',headers:{apikey:anonKey,Authorization:authorization,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
    if(!res.ok) throw new Error('No se pudieron consultar los datos o falta permiso');
    return res.json();
  }
  return {get:path=>request<Row[]>(path),rpc:(name,body)=>request(`rpc/${name}`,body)};
}
const ROW_LIMIT=1000;
// Names for the ids of the answer. A missing permission hides the name, never the whole answer.
export async function loadDirectory(read:Reader):Promise<Directory> {
  const optional=(path:string):Promise<Row[]>=>read.get(path).then(rows=>Array.isArray(rows)?rows:[]).catch(()=>[]);
  const [customers,vehicles,orders]=await Promise.all([optional(`customers?select=id,name&limit=${ROW_LIMIT}`),
    optional(`vehicles?select=id,plate,brand,model&limit=${ROW_LIMIT}`),optional(`work_orders?select=id,service,status,active_estimate_id,customer_id,vehicle_id,internal_job&order=created_at.desc&limit=${ROW_LIMIT}`)]);
  return {customers:new Map(customers.map(row=>[String(row.id),String(row.name)])),
    vehicles:new Map(vehicles.map(row=>[String(row.id),[`${row.brand??''} ${row.model??''}`.trim(),row.plate].filter(Boolean).join(' ')])),
    orders:new Map(orders.map(row=>[String(row.id),row]))};
}
const executions=(read:Reader,orderId:string|null=null):Promise<Row[]>=>read.rpc<Row[]>('budget_execution',{order_id:orderId});
const unissuedRentals=(read:Reader):Promise<Row[]>=>read.rpc<Row[]>('unissued_rentals',{});
const diaryOf=(read:Reader,desde:string,hasta:string):Promise<Row>=>read.rpc<Row>('cash_diary',{from_date:desde,to_date:hasta,account_filter:null});

async function search(read:Reader,text:string):Promise<Row> {
  const wanted=plain(text);const directory=await loadDirectory(read);
  const reservations=await read.get('reservations?select=folio_number,starts_at,ends_at,status,rental_state,customer_snapshot,vehicle_snapshot&order=starts_at.desc&limit=500').catch(()=>[] as Row[]);
  const orderId=/\d/.test(text)?orderIdOf(text):null;
  const trabajos=[...directory.orders.values()].filter(row=>row.id===orderId||plain(jobLabel(directory,row.id)).includes(wanted))
    .slice(0,15).map(row=>({trabajo:jobLabel(directory,row.id),estado:jobStateOf(row.status,!!row.active_estimate_id)}));
  const alquileres=reservations.map(rentalRow).filter(row=>plain(Object.values(row).join(' ')).includes(wanted)).slice(0,15);
  const named=(source:ReadonlyMap<string,string>):string[]=>[...source.values()].filter(name=>plain(name).includes(wanted)).slice(0,15);
  return {clientes:named(directory.customers),vehiculos:named(directory.vehicles),trabajos,alquileres};
}
function rentalRow(x:Row):Row {
  const c=(x.customer_snapshot ?? {}) as Row, car=(x.vehicle_snapshot ?? {}) as Row;
  return {folio:folioOf('ALQ',x.folio_number),cliente:c.name,placa:car.plate,marca:car.brand,modelo:car.model,desde:localMoment(x.starts_at,true),hasta:localMoment(x.ends_at,true),estado:x.rental_state};
}
async function orderDetail(read:Reader,orderId:string):Promise<Row> {
  const id=encodeURIComponent(orderId);
  const [orden,tareas,costos,presupuestos]=await Promise.all([
    read.get(`work_orders?select=id,area,service,status,active_estimate_id,technician,due&id=eq.${id}&limit=1`),
    read.get(`workshop_tasks?select=description,assignee_label,status&order_id=eq.${id}&limit=200`),
    read.get(`workshop_costs?select=description,amount,disposition&order_id=eq.${id}&limit=200`),
    read.get(`estimate_versions?select=folio_number,revision,status,snapshot&order_id=eq.${id}&order=revision.desc&limit=50`)]);
  const job=orden[0];
  return {orden:job?{id:job.id,area:job.area,trabajo:job.service,estado:jobStateOf(job.status,!!job.active_estimate_id),responsable:job.technician,fecha:job.due}:null,tareas,costos,presupuestos:presupuestos.map(q=>({folio:folioOf('PRE',q.folio_number),version:q.revision,estado:q.status,precio:(q.snapshot as Row)?.total}))};
}
async function businessSummary(read:Reader,desde:string,hasta:string,day:string):Promise<Row> {
  const [diary,documents,rows,fleet,stock]=await Promise.all([diaryOf(read,desde,hasta),read.rpc<Row[]>('receivables_at',{cutoff:day}),
    executions(read),read.get(`vehicles?select=status,in_rental_fleet&limit=${ROW_LIMIT}`),read.get(`stock_items?select=quantity&limit=${ROW_LIMIT}`).catch(()=>[] as Row[])]);
  const flota=fleet.reduce<Record<string,number>>((all,car)=>({...all,[String(car.status)]:(all[String(car.status)]??0)+1}),{});
  const directory:Directory={customers:new Map(),vehicles:new Map(),orders:new Map()};
  return {dinero:moneyOfPeriod(diary,desde,hasta),por_cobrar_emitido:Math.round(documents.reduce((sum,row)=>sum+Number(row.balance??0)*100,0))/100,
    ganancia_de_trabajos:(jobProfits(rows,directory) as {totales:Row}).totales,ordenes_abiertas:rows.filter(row=>row.status!=='Entregado').length,
    flota,articulos_sin_existencias:stock.filter(x=>Number(x.quantity)===0).length};
}
async function accounts(read:Reader):Promise<Row[]> {
  const groups=await Promise.all(['customer_payments?select=account,method','expenses?select=account,method','cash_entries?select=account'].map(path=>read.get(`${path}&limit=${ROW_LIMIT}`)));
  const uses=new Map<string,{count:number;methods:Set<string>}>();
  for(const row of groups.flat()) {if(typeof row.account!=='string' || !row.account) continue;
    const use=uses.get(row.account)??{count:0,methods:new Set<string>()}; use.count++; if(typeof row.method==='string' && row.method) use.methods.add(row.method); uses.set(row.account,use);}
  return [...uses].sort((a,b)=>b[1].count-a[1].count).map(([cuenta,use])=>({cuenta,conteo:use.count,medios:[...use.methods]}));
}
export async function receivables(read:Reader,day:string,onlyOpen:boolean):Promise<Row[]> {
  const [rows,directory]=await Promise.all([read.rpc<Row[]>('receivables_at',{cutoff:day}),loadDirectory(read)]);
  return rows.filter(row=>!onlyOpen||Number(row.balance)>0).map(x=>({id:x.id,folio:folioOf('CAR',x.folio_number),
    cliente:(x.customer_snapshot as Row|undefined)?.name??directory.customers.get(String(x.current_customer_id??x.customer_id)),descripcion:x.description,
    ...(x.order_id?{trabajo:jobLabel(directory,x.order_id)}:{}),importe:x.amount,saldo:x.balance,emitido:x.issued_on,vence:x.due_on,dias_vencido:Math.max(0,Number(x.days_overdue??0))}));
}
const simpleReads:Partial<Record<ToolName,string>>={
  vehiculos:'vehicles?select=plate,brand,model,year,status,ownership,in_rental_fleet,readiness_hold&order=plate&limit=200',
  clientes:'customers?select=name,document,phone,type&merged_into=is.null&order=name&limit=200',
  inventario:'stock_items?select=sku,name,unit,quantity,stock_value&order=name&limit=200',
};
const reservationFields='select=folio_number,starts_at,ends_at,status,rental_state,customer_snapshot,vehicle_snapshot&order=starts_at.desc&limit=100';
async function answer(name:ToolName,args:Record<string,string>,read:Reader,day:string):Promise<unknown> {
  const simple=simpleReads[name]; if(simple) return read.get(simple);
  switch(name) {
    case 'dinero_periodo': return moneyOfPeriod(await diaryOf(read,args.desde,args.hasta),args.desde,args.hasta);
    case 'movimientos': {const [diary,directory]=await Promise.all([diaryOf(read,args.desde,args.hasta),loadDirectory(read)]);return movements(diary,directory,args);}
    case 'gastos': {const [diary,directory]=await Promise.all([diaryOf(read,args.desde,args.hasta),loadDirectory(read)]);return movements(diary,directory,{tipo:'Salida',medio:args.medio});}
    case 'diario_hoy': {const [diary,directory]=await Promise.all([diaryOf(read,day,day),loadDirectory(read)]);return {...moneyOfPeriod(diary,day,day),...movements(diary,directory,{})};}
    case 'ganancia_trabajos': {const [rows,directory]=await Promise.all([executions(read),loadDirectory(read)]);return jobProfits(rows,directory);}
    case 'proveedores_por_pagar': {const [rows,directory]=await Promise.all([executions(read),loadDirectory(read)]);return supplierDebts(rows,directory);}
    case 'dinero_por_revisar': {const [rows,rentals,directory]=await Promise.all([executions(read),unissuedRentals(read),loadDirectory(read)]);return moneyToReview(rows,rentals,directory);}
    case 'presupuesto_vs_gastado': {const [rows,directory]=await Promise.all([executions(read,orderIdOf(args.folio)),loadDirectory(read)]);
      if(!rows[0]) return {error:'No existe ese trabajo'}; return budgetVersusActual(rows[0],directory);}
    case 'buscar': return search(read,args.texto);
    case 'taller_orden': return orderDetail(read,orderIdOf(args.folio)!);
    case 'resumen_negocio': return businessSummary(read,args.desde,args.hasta,day);
    case 'cuentas_caja': return accounts(read);
    case 'documentos': return receivables(read,day,false);
    case 'cuentas_por_cobrar': {const [documents,rows,rentals,directory]=await Promise.all([receivables(read,day,true),executions(read),unissuedRentals(read),loadDirectory(read)]);return amountsOwed(documents,rows,rentals,directory);}
    case 'reservas': return (await read.get(`reservations?${reservationFields}`)).map(rentalRow);
    case 'alquileres_activos': return (await read.get(`reservations?${reservationFields}&status=eq.Confirmada&rental_state=eq.Entregado`)).map(rentalRow);
    case 'trabajos_taller': {const directory=await loadDirectory(read);
      return (await read.get('work_orders?select=id,area,service,status,active_estimate_id,technician&status=neq.Entregado&order=created_at.desc&limit=100')).map(row=>({id:row.id,trabajo:jobLabel(directory,row.id),area:row.area,etapa:jobStateOf(row.status,!!row.active_estimate_id),responsable:row.technician}));}
    case 'presupuestos': {const directory=await loadDirectory(read);
      return (await read.get('estimate_versions?select=folio_number,order_id,revision,status,snapshot,created_at&order=created_at.desc&limit=60')).map(x=>{const quote=(x.snapshot ?? {}) as Row;
        return {folio:folioOf('PRE',x.folio_number),trabajo:jobLabel(directory,x.order_id),version:x.revision,estado:x.status,costo:quote.cost,precio:quote.total,partidas:((quote.lines as Row[]|undefined)??[]).map(line=>line.description),fecha:localMoment(x.created_at)};});}
    case 'pagos': {const directory=await loadDirectory(read);
      return (await read.get('customer_payments?select=folio_number,paid_on,amount,method,account,customer_id&order=paid_on.desc&limit=60')).map(x=>({folio:folioOf('REC',x.folio_number),fecha:x.paid_on,importe:x.amount,medio:x.method,cuenta:x.account,cliente:directory.customers.get(String(x.customer_id))}));}
    case 'recibos_disponibles': {const [diary,directory]=await Promise.all([diaryOf(read,args.desde,args.hasta),loadDirectory(read)]);
      if(!Array.isArray(diary.rows)) throw new Error('Datos inválidos');
      return (diary.rows as Row[]).filter(x=>x.source_type==='receipt' && Number(x.unapplied_amount)>0).map(x=>({id:String(x.id).replace(/^receipt:/,''),folio:folioOf('REC',x.folio_number),fecha:x.date,importe:x.amount,disponible:x.unapplied_amount,cliente:directory.customers.get(String(x.customer_id)),cuenta:x.account}));}
    case 'vehiculos_disponibles': return read.rpc('rental_alternatives',{starts_at:args.desde,ends_at:args.hasta});
    case 'esquema': return {dinero:'entradas, salidas, medio de pago, cuenta y área',trabajos:'etapa, tareas, presupuesto contra gastado, ganancia y saldo',alquileres:'reservas, entregas, devoluciones y saldos',vehiculos:'placa, estado y propiedad',clientes:'nombre, documento y teléfono',inventario:'artículo y existencias'};
    default: throw new Error('Herramienta inválida');
  }
}
const MAX_RESULT=16000;
// A long list is shortened and says so. Failing the whole answer would leave the person with nothing.
export function bounded(data:unknown):unknown {
  if(JSON.stringify(data)?.length<=MAX_RESULT) return data;
  if(Array.isArray(data)) {let size=data.length; while(size>1 && JSON.stringify(data.slice(0,size)).length>MAX_RESULT) size=Math.floor(size*0.8); return {filas:data.slice(0,size),aviso:`Se muestran ${size} de ${data.length}; acote la consulta para ver el resto.`};}
  if(data && typeof data==='object') {
    const largest=Object.entries(data).filter(([,value])=>Array.isArray(value)).sort((a,b)=>JSON.stringify(b[1]).length-JSON.stringify(a[1]).length)[0];
    if(largest) {const rows=largest[1] as unknown[];const keep=Math.max(1,Math.floor(rows.length*0.7)); if(keep<rows.length) return bounded({...data,[largest[0]]:rows.slice(0,keep),aviso:`La lista «${largest[0]}» está recortada; acote la consulta para ver el resto.`});}
  }
  throw new Error('Resultado demasiado grande; reduzca el alcance');
}
export async function runTool(name:string, args:unknown, url:string, anonKey:string, authorization:string):Promise<unknown> {
  const v=validateTool(name,args);
  return answer(v.name,v.args,reader(url,anonKey,authorization),today());
}
