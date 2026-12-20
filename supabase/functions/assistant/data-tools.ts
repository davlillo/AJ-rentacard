// Free questions over the records of the business. Nothing here is SQL: the model picks a list and fields of
// this catalogue, the rows are read with the session of the person who asks, and the totals are made here.
// @ts-ignore Deno requires explicit TypeScript extensions.
import {folioOf,jobLabel,jobStateOf,plain,type Directory} from './money-tools.ts';
type Row=Record<string,unknown>;
interface Reads {get:(path:string)=>Promise<Row[]>;rpc:<T=Row[]>(name:string,body:unknown)=>Promise<T>;}
export interface Names extends Directory {rentals:ReadonlyMap<string,string>;people:ReadonlyMap<string,string>;}
type Column=(row:Row,names:Names)=>unknown;
interface Dataset {table:string;about:string;columns:Record<string,Column>;expand?:(row:Row)=>Row[];}

const ZONE='America/El_Salvador';
const DAY=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const HOUR=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'});
const day=(value:unknown):string|null=>{
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(value)))return String(value);
  const date=new Date(String(value??''));return value==null||Number.isNaN(date.getTime())?null:DAY.format(date);
};
const number=(value:unknown):number|null=>value==null||value===''||!Number.isFinite(Number(value))?null:Number(value);
const text=(field:string):Column=>row=>row[field]??null;
const amount=(field:string):Column=>row=>number(row[field]);
const on=(field:string):Column=>row=>day(row[field]);
const hour=(field:string):Column=>row=>day(row[field])?HOUR.format(new Date(String(row[field]))):null;
const yes=(test:(row:Row)=>unknown):Column=>row=>test(row)?'sí':'no';
const customer:Column=(row,names)=>names.customers.get(String(row.customer_id))??(row.customer_snapshot as Row|undefined)?.name??null;
const vehicle:Column=(row,names)=>names.vehicles.get(String(row.vehicle_id))??null;
const job=(field='order_id'):Column=>(row,names)=>row[field]?jobLabel(names,row[field]):null;
const rental:Column=(row,names)=>row.reservation_id?names.rentals.get(String(row.reservation_id))??null:null;
const person=(field:string):Column=>(row,names)=>names.people.get(String(row[field]))??null;
const quote=(field:string):Column=>row=>number((row.snapshot as Row|undefined)?.[field]);
const line=(field:string):Column=>row=>(row.line as Row|undefined)?.[field]??null;
const lineAmount=(field:string):Column=>row=>number((row.line as Row|undefined)?.[field]);
const jobOf=(field:'customer_id'|'vehicle_id'):Column=>(row,names)=>
  (field==='customer_id'?names.customers:names.vehicles).get(String(names.orders.get(String(row.order_id))?.[field]))??null;
const customerOfQuote:Column=(row,names)=>jobOf('customer_id')(row,names)??(row.customer_snapshot as Row|undefined)?.name??null;
const current:Column=(row,names)=>names.orders.get(String(row.order_id))?.active_estimate_id===row.id?'sí':'no';
const linked=(field:string):Column=>(row,names)=>customer((row[field] as Row|undefined)??{},names);
function rentalDays(row:Row):number|null{
  const from=Date.parse(String(row.starts_at)),to=Date.parse(String(row.ends_at));
  return Number.isFinite(from)&&Number.isFinite(to)?Math.max(1,Math.ceil((to-from)/86400000)):null;
}
const ACTIONS:Record<string,string>={INSERT:'Registró',UPDATE:'Modificó',DELETE:'Eliminó',WORK_COMPLETED:'Terminó el trabajo'};
const ENTITIES:Record<string,string>={work_orders:'Trabajo',reservations:'Alquiler',customers:'Cliente',vehicles:'Vehículo',expenses:'Gasto',customer_payments:'Cobro',billing_documents:'Importe emitido',estimate_versions:'Presupuesto',
  estimate_approvals:'Decisión del cliente',workshop_costs:'Gasto de trabajo',cost_allocations:'Relación de gasto',payment_applications:'Aplicación de cobro',payment_refunds:'Devolución de dinero',cash_entries:'Movimiento de caja',vehicle_commitments:'Calendario',
  workshop_inspections:'Inspección de ingreso',workshop_deliveries:'Entrega de taller',receipt_operation_contexts:'Anticipo',rental_extra_proposals:'Extra de alquiler',rental_inspections:'Inspección de alquiler',rental_periods:'Período de alquiler',rental_contracts:'Contrato',workshop_tasks:'Tarea',billing_credits:'Rebaja',stock_items:'Artículo',stock_movements:'Movimiento de inventario'};

export const DATASETS:Readonly<Record<string,Dataset>>={
  clientes:{table:'customers?select=id,name,type,phone,document,email,created_at&merged_into=is.null',about:'personas y empresas',
    columns:{fecha:on('created_at'),nombre:text('name'),tipo:text('type'),telefono:text('phone'),documento:text('document'),correo:text('email')}},
  vehiculos:{table:'vehicles?select=*',about:'flota propia y vehículos de clientes',
    columns:{fecha:on('created_at'),placa:text('plate'),marca:text('brand'),modelo:text('model'),año:amount('year'),categoria:text('category'),color:text('color'),tarifa_diaria:amount('daily'),kilometraje:amount('km'),
      propiedad:text('ownership'),dueño:(row,names)=>names.customers.get(String(row.owner_customer_id))??null,estado:text('status'),de_alquiler:yes(row=>row.in_rental_fleet),por_liberar:yes(row=>row.readiness_hold)}},
  trabajos:{table:'work_orders?select=*',about:'trabajos del taller, abiertos y entregados; fecha = ingreso',
    columns:{fecha:on('created_at'),trabajo:job('id'),cliente:customer,vehiculo:vehicle,servicio:text('service'),area:text('area'),estado:row=>jobStateOf(row.status,!!row.active_estimate_id),responsable:text('technician'),fecha_prometida:on('due'),interno:yes(row=>row.internal_job)}},
  alquileres:{table:'reservations?select=*',about:'reservas y alquileres; fecha = salida; reserva dice si está confirmada o cancelada, y situacion si ya se entregó o devolvió',
    columns:{fecha:on('starts_at'),hora:hour('starts_at'),folio:row=>folioOf('ALQ',row.folio_number),cliente:customer,vehiculo:vehicle,regreso:on('ends_at'),hora_regreso:hour('ends_at'),dias:rentalDays,sin_fecha_regreso:yes(row=>row.open_ended),
      tarifa_diaria:amount('daily_rate'),total:amount('total'),reserva:text('status'),situacion:text('rental_state')}},
  presupuestos:{table:'estimate_versions?select=*',about:'cada versión de presupuesto; para no contar dos veces un trabajo filtre vigente = sí',
    columns:{fecha:on('created_at'),folio:row=>folioOf('PRE',row.folio_number),version:amount('revision'),vigente:current,trabajo:job(),cliente:customerOfQuote,estado:text('status'),costo_previsto:quote('cost'),precio:quote('total'),descuento:quote('discount'),ganancia_prevista:quote('margin')}},
  partidas:{table:'estimate_versions?select=*',about:'cada línea de cada presupuesto (repuestos y mano de obra); filtre vigente = sí',
    expand:row=>(((row.snapshot as Row|undefined)?.lines as Row[]|undefined)??[]).map(item=>({...row,line:item})),
    columns:{fecha:on('created_at'),folio:row=>folioOf('PRE',row.folio_number),vigente:current,trabajo:job(),cliente:customerOfQuote,estado:text('status'),partida:line('description'),tipo:line('kind'),cantidad:lineAmount('quantity'),costo_previsto:lineAmount('cost'),precio:lineAmount('price')}},
  cobros:{table:'customer_payments?select=*',about:'recibos: dinero recibido de clientes',
    columns:{fecha:on('paid_on'),folio:row=>folioOf('REC',row.folio_number),cliente:customer,importe:amount('amount'),medio:text('method'),cuenta:text('account'),referencia:text('reference')}},
  gastos:{table:'expenses?select=*',about:'dinero que salió por gastos y pagos a proveedores; no incluye compras a crédito sin pagar',
    columns:{fecha:on('date'),concepto:text('concept'),categoria:text('category'),importe:amount('amount'),medio:text('method'),cuenta:text('account'),trabajo:job('operation_id'),vehiculo:vehicle,alquiler:rental,comprobante:row=>/^sin factura/i.test(String(row.support??''))?null:row.support??null}},
  costos_trabajo:{table:'workshop_costs?select=*',about:'gastos de los trabajos, pagados o a crédito, con proveedor',
    columns:{fecha:on('occurred_at'),trabajo:job(),cliente:jobOf('customer_id'),vehiculo:jobOf('vehicle_id'),concepto:text('description'),cantidad:amount('quantity'),costo_unitario:amount('unit_cost'),importe:amount('amount'),proveedor:text('supplier')}},
  documentos:{table:'billing_documents?select=*',about:'importes emitidos a clientes; el saldo se consulta en cuentas_por_cobrar',
    columns:{fecha:on('issued_on'),folio:row=>folioOf('CAR',row.folio_number),cliente:customer,descripcion:text('description'),trabajo:job(),alquiler:rental,importe:amount('amount'),vence:on('due_on')}},
  descuentos:{table:'billing_credits?select=*,billing_documents(customer_id)',about:'rebajas hechas a importes ya emitidos',columns:{fecha:on('credited_on'),cliente:linked('billing_documents'),importe:amount('amount'),motivo:text('reason')}},
  devoluciones:{table:'payment_refunds?select=*,customer_payments!inner(customer_id)',about:'dinero devuelto a clientes',columns:{fecha:on('refunded_on'),cliente:linked('customer_payments'),importe:amount('amount'),medio:text('refund_method'),cuenta:text('refund_account'),motivo:text('reason')}},
  movimientos_caja:{table:'cash_entries?select=*',about:'remesas, aperturas y traslados entre cuentas',columns:{fecha:on('date'),tipo:text('kind'),cuenta:text('account'),cuenta_destino:text('counter_account'),importe:amount('amount'),concepto:text('concept'),motivo:text('reason')}},
  tareas:{table:'workshop_tasks?select=*',about:'tareas del taller',columns:{fecha:on('created_at'),trabajo:job(),tarea:text('description'),responsable:row=>row.responsible_name||row.assignee_label||null,estado:text('status')}},
  inspecciones_taller:{table:'workshop_inspections?select=*',about:'cómo llegó el vehículo al taller',columns:{fecha:on('created_at'),trabajo:job(),kilometraje:amount('km'),combustible:amount('fuel'),condicion:text('condition'),accesorios:text('accessories')}},
  inspecciones_alquiler:{table:'rental_inspections?select=*',about:'cómo salió y cómo volvió cada vehículo alquilado',columns:{fecha:on('occurred_at'),alquiler:rental,tipo:text('kind'),kilometraje:amount('km'),combustible:amount('fuel'),condicion:text('condition'),accesorios:text('accessories')}},
  entregas_taller:{table:'workshop_deliveries?select=*',about:'trabajos entregados: quién recibió y si salió con saldo autorizado',columns:{fecha:on('created_at'),trabajo:job(),cliente:jobOf('customer_id'),recibio:text('recipient'),con_excepcion:yes(row=>row.exception),motivo:row=>row.credit_reason||row.reason||null}},
  calendario:{table:'vehicle_commitments?select=*&active=is.true',about:'fechas en que cada vehículo está ocupado',columns:{fecha:on('starts_at'),hasta:on('ends_at'),vehiculo:vehicle,tipo:text('kind'),alquiler:rental,trabajo:job(),motivo:text('reason')}},
  extras_alquiler:{table:'rental_extra_proposals?select=*',about:'cobros extra de alquileres (combustible, golpes, días)',columns:{fecha:on('created_at'),alquiler:rental,descripcion:text('description'),importe:amount('amount'),estado:text('status'),motivo:text('reason')}},
  contratos:{table:'rental_contracts?select=*',about:'versiones de contratos de alquiler',columns:{fecha:on('created_at'),alquiler:rental,version:amount('revision'),condiciones:text('conditions'),motivo:text('reason')}},
  inventario:{table:'stock_items?select=*',about:'existencias de repuestos',columns:{fecha:on('created_at'),codigo:text('sku'),articulo:text('name'),unidad:text('unit'),existencias:amount('quantity'),valor:amount('stock_value')}},
  movimientos_inventario:{table:'stock_movements?select=*,stock_items(name)',about:'entradas y salidas de repuestos',columns:{fecha:on('created_at'),articulo:row=>(row.stock_items as Row|null)?.name??null,tipo:text('kind'),cantidad:amount('quantity'),importe:amount('amount'),trabajo:job(),motivo:text('reason')}},
  compras_inventario:{table:'purchase_orders?select=*,stock_items(name)',about:'pedidos de repuestos para inventario',columns:{fecha:on('created_at'),articulo:row=>(row.stock_items as Row|null)?.name??null,proveedor:text('supplier'),cantidad:amount('quantity'),costo_unitario:amount('unit_cost'),estado:text('status')}},
  tarifas_taller:{table:'workshop_tariffs?select=*',about:'precios guardados de servicios',columns:{fecha:on('created_at'),codigo:text('code'),servicio:text('description'),tipo:text('kind'),costo_unitario:amount('unit_cost'),precio_unitario:amount('unit_price')}},
  comisiones:{table:'commission_entries?select=*',about:'comisiones de vendedores',columns:{fecha:on('cutoff'),vendedor:person('seller_id'),alquiler:rental,base:amount('eligible_base'),importe:amount('amount')}},
  historial:{table:'audit_events?select=id,actor,entity,entity_id,action,created_at',about:'quién registró o cambió algo y cuándo (solo gerencia)',
    columns:{fecha:on('created_at'),hora:hour('created_at'),persona:person('actor'),accion:row=>ACTIONS[String(row.action)]??row.action,registro:row=>ENTITIES[String(row.entity)]??String(row.entity).replaceAll('_',' '),
      referencia:(row,names)=>row.entity==='work_orders'?jobLabel(names,row.entity_id):names.rentals.get(String(row.entity_id))??names.vehicles.get(String(row.entity_id))??names.customers.get(String(row.entity_id))??null}},
};

const PAGE=1000,MAX_PAGES=10;
// The data service cuts every answer at 1000 rows without saying so: a total needs all the pages.
export async function readAll(read:Reads,path:string):Promise<{rows:Row[];complete:boolean}>{
  let rows:Row[]=[];
  for(let page=0;page<MAX_PAGES;page++){
    const next=await read.get(`${path}&order=id&limit=${PAGE}&offset=${page*PAGE}`);rows=[...rows,...next];
    if(next.length<PAGE)return {rows,complete:true};
  }
  return {rows,complete:false};
}
export async function loadNames(read:Reads,directory:Directory):Promise<Names>{
  const [rentals,people]=await Promise.all([readAll(read,'reservations?select=id,folio_number,customer_snapshot,vehicle_snapshot').then(result=>result.rows).catch(()=>[] as Row[]),
    read.rpc<unknown>('administration_users',{}).then(rows=>Array.isArray(rows)?rows as Row[]:[]).catch(()=>[] as Row[])]);
  return {...directory,rentals:new Map(rentals.map(row=>[String(row.id),[folioOf('ALQ',row.folio_number),(row.vehicle_snapshot as Row|undefined)?.plate,(row.customer_snapshot as Row|undefined)?.name].filter(Boolean).join(' · ')])),
    // The user name is enough to recognise a colleague: the full address does not travel to the model.
    people:new Map(people.map(row=>[String(row.id),String(row.email??'Usuario').split('@')[0]]))};
}
export function shape(name:string,rows:readonly Row[],names:Names):Row[]{
  const {columns,expand}=DATASETS[name];
  return (expand?rows.flatMap(expand):rows).map(row=>Object.fromEntries(Object.entries(columns).map(([field,value])=>[field,value(row,names)])));
}

const CONDITIONS=['igual','distinto','contiene','mayor_o_igual','menor_o_igual','vacio','con_dato'] as const;
const PERIODS=['mes','semana','dia_semana'] as const;
const GROUP_ORDERS=['cantidad','suma','promedio','minimo','maximo','grupo'] as const;
const WEEKDAYS=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
interface Filter {campo:string;condicion:typeof CONDITIONS[number];valor?:string;}
export interface Query {lista:string;desde?:string;hasta?:string;texto?:string;filtros?:Filter[];agrupar_por?:string;medir?:string;ordenar_por?:string;ascendente?:boolean;limite?:number;}
const MAX_ROWS=60;

export const queryDefinition={type:'function',function:{name:'consultar_datos',
  description:`Consulta libre de los registros: filtra, cuenta, suma, promedia, agrupa y ordena. Úsela para todo lo que no responda otra herramienta (cuántos, cuál más, promedios, por mes, por proveedor, historial, último…). Listas y campos:\n${Object.entries(DATASETS).map(([name,set])=>`- ${name} (${set.about}): ${Object.keys(set.columns).join(', ')}`).join('\n')}`,
  parameters:{type:'object',properties:{lista:{type:'string',enum:Object.keys(DATASETS)},desde:{type:'string',description:'AAAA-MM-DD, sobre el campo fecha'},hasta:{type:'string',description:'AAAA-MM-DD, sobre el campo fecha'},
    texto:{type:'string',description:'Palabra que debe aparecer en cualquier campo'},
    filtros:{type:'array',items:{type:'object',properties:{campo:{type:'string'},condicion:{type:'string',enum:[...CONDITIONS]},valor:{type:'string'}},required:['campo','condicion'],additionalProperties:false}},
    agrupar_por:{type:'string',description:'Un campo de la lista, o mes, semana, dia_semana (según fecha)'},medir:{type:'string',description:'Campo numérico: devuelve suma, promedio, mínimo y máximo'},
    ordenar_por:{type:'string',description:'Campo de la lista; en grupos: cantidad, suma, promedio, minimo, maximo o grupo'},ascendente:{type:'boolean'},limite:{type:'number',description:`Filas o grupos, máximo ${MAX_ROWS}`}},required:['lista'],additionalProperties:false}}};

function periodOf(period:string,value:unknown):string{
  if(!value)return 'Sin fecha';
  if(period==='mes')return String(value).slice(0,7);
  const date=new Date(`${String(value)}T12:00:00Z`);if(period==='dia_semana')return WEEKDAYS[date.getUTCDay()];
  return `Semana del ${new Date(date.getTime()-(date.getUTCDay()+6)%7*86400000).toISOString().slice(0,10)}`;
}
// Amounts are added as whole numbers: 0.1 + 0.2 must be 0.3.
const SCALE=10000;
function measure(rows:readonly Row[],field:string):Row{
  const values=rows.map(row=>number(row[field])).filter((value):value is number=>value!==null);
  if(!values.length)return {suma:0,con_dato:0};
  const sum=values.reduce((total,value)=>total+Math.round(value*SCALE),0);
  return {suma:sum/SCALE,promedio:Math.round(sum/values.length/SCALE*100)/100,minimo:values.reduce((a,b)=>Math.min(a,b)),maximo:values.reduce((a,b)=>Math.max(a,b)),...(values.length<rows.length?{con_dato:values.length}:{})};
}
function matches(value:unknown,filter:Filter):boolean{
  const wanted=filter.valor??'',same=typeof value==='number'?value===number(wanted):plain(value)===plain(wanted);
  switch(filter.condicion){
    case 'vacio':return value===null||value==='';
    case 'con_dato':return value!==null&&value!=='';
    case 'igual':return same;
    case 'distinto':return !same;
    case 'contiene':return plain(value).includes(plain(wanted));
    default:{
      const limit=typeof value==='number'?number(wanted):wanted;if(value===null||limit===null)return false;
      return filter.condicion==='mayor_o_igual'?(value as string|number)>=limit:(value as string|number)<=limit;
    }
  }
}
function compare(a:unknown,b:unknown):number{
  if(typeof a==='number'&&typeof b==='number')return a-b;
  if(a==null||b==null)return Number(a!=null)-Number(b!=null);
  return String(a).localeCompare(String(b),'es');
}
// The message says what is valid: the model corrects the question by itself.
export function checkQuery(value:unknown):Query{
  const query=(value??{}) as Query;const set=Object.hasOwn(DATASETS,String(query.lista))?DATASETS[query.lista]:undefined;
  if(!set)throw new Error(`Lista desconocida. Use: ${Object.keys(DATASETS).join(', ')}.`);
  const fields=Object.keys(set.columns);const known=(field:unknown,extra:readonly string[]=[]):void=>{
    if(field!==undefined&&field!==''&&!fields.includes(String(field))&&!extra.includes(String(field)))throw new Error(`El campo «${String(field).slice(0,40)}» no existe en ${query.lista}. Campos: ${fields.join(', ')}.`);};
  if(query.filtros!==undefined&&!Array.isArray(query.filtros))throw new Error('filtros debe ser una lista.');
  for(const filter of query.filtros??[]){known(filter?.campo??'(vacío)');if(!CONDITIONS.includes(filter.condicion))throw new Error(`Condición desconocida. Use: ${CONDITIONS.join(', ')}.`);}
  for(const limit of [query.desde,query.hasta])if(limit&&(!/^\d{4}-\d{2}-\d{2}$/.test(limit)||Number.isNaN(Date.parse(limit))))throw new Error('Las fechas van como AAAA-MM-DD.');
  known(query.agrupar_por,PERIODS);known(query.medir);known(query.ordenar_por,GROUP_ORDERS);
  return query;
}
const withoutEmpty=(row:Row):Row=>Object.fromEntries(Object.entries(row).filter(([,value])=>value!==null&&value!==''));
export function runQuery(query:Query,rows:readonly Row[]):Row{
  const wanted=plain(query.texto);
  const found=rows.filter(row=>(!query.desde||String(row.fecha??'')>=query.desde)&&(!query.hasta||(row.fecha!==null&&String(row.fecha)<=query.hasta))
    &&(!wanted||plain(Object.values(row).join(' ')).includes(wanted))&&(query.filtros??[]).every(filter=>matches(row[filter.campo],filter)));
  const limit=Math.min(MAX_ROWS,Math.max(1,Math.trunc(Number(query.limite)||20))),direction=query.ascendente?1:-1;
  const total:Row={cantidad:found.length,...(query.medir?{medida:query.medir,...measure(found,query.medir)}:{})};
  const asked=query.ordenar_por??'';
  if(query.agrupar_por){
    const key=query.agrupar_por,byPeriod=(PERIODS as readonly string[]).includes(key),groups=new Map<string,Row[]>();
    for(const row of found){const name=byPeriod?periodOf(key,row.fecha):String(row[key]??'Sin dato');groups.set(name,[...(groups.get(name)??[]),row]);}
    const by=(GROUP_ORDERS as readonly string[]).includes(asked)?asked:key==='mes'||key==='semana'?'grupo':query.medir?'suma':'cantidad';
    const all:Row[]=[...groups].map(([grupo,items])=>({grupo,cantidad:items.length,...(query.medir?measure(items,query.medir):{})}) as Row).sort((a,b)=>direction*compare(a[by],b[by]));
    return {total,cantidad_de_grupos:all.length,grupos:all.slice(0,limit),...(all.length>limit?{aviso:`Se muestran ${limit} de ${all.length} grupos; el total sí incluye todo.`}:{})};
  }
  const by=Object.hasOwn(found[0]??{},asked)?asked:'fecha';
  const sorted=[...found].sort((a,b)=>direction*compare(a[by],b[by]));
  return {total,filas:sorted.slice(0,limit).map(withoutEmpty),...(sorted.length>limit?{aviso:`Se muestran ${limit} de ${sorted.length}; el total sí incluye todo.`}:{})};
}
export async function queryData(read:Reads,names:()=>Promise<Names>,args:unknown):Promise<Row>{
  let query:Query;try{query=checkQuery(args);}catch(cause){return {error:(cause as Error).message};}
  const [{rows,complete},known]=await Promise.all([readAll(read,DATASETS[query.lista].table),names()]);
  return {...runQuery(query,shape(query.lista,rows,known)),...(complete?{}:{incompleto:`Solo se leyeron ${rows.length} registros; el total puede ser mayor.`})};
}

// Everything known about one customer, vehicle or rental, so a single reading answers «¿qué hay de…?».
const NO_PERMISSION='No se pudo leer o no tiene permiso para verlo';
const FILE_ROWS=25;
async function listOf(read:Reads,names:Names,name:string,filter:string):Promise<unknown>{
  try{
    const {rows}=await readAll(read,`${DATASETS[name].table}&${filter}`);
    const all=shape(name,rows,names).map(withoutEmpty).sort((a,b)=>compare(b.fecha,a.fecha));
    return all.length>FILE_ROWS?{cantidad:all.length,mas_recientes:all.slice(0,FILE_ROWS)}:all;
  }catch{return NO_PERMISSION;}
}
const pick=(options:string[],kind:string):Row=>options.length?{varios:options.slice(0,15),aviso:`Hay ${options.length} ${kind} que coinciden; pregunte cuál.`}:{error:`No encontré ${kind} con ese dato.`};
export async function customerFile(read:Reads,names:Names,wanted:string,owed:(ids:ReadonlySet<string>)=>Promise<unknown>):Promise<Row>{
  const {rows}=await readAll(read,'customers?select=*');const active=rows.filter(row=>!row.merged_into),name=plain(wanted),digits=wanted.replace(/\D/g,'');
  const exact=active.filter(row=>plain(row.name)===name);
  const found=exact.length?exact:active.filter(row=>(name&&plain(row.name).includes(name))||(digits.length>=4&&[row.phone,row.document].some(value=>String(value??'').replace(/\D/g,'').includes(digits))));
  if(found.length!==1)return pick(found.map(row=>[row.name,row.phone].filter(Boolean).join(' · ')),'clientes');
  // Two records joined into one keep their old movements under the old record.
  const ids=[String(found[0].id),...rows.filter(row=>row.merged_into===found[0].id).map(row=>String(row.id))],mine=`customer_id=in.(${ids.join(',')})`;
  const [estado_de_cuenta,devoluciones,trabajos,alquileres,cobros]=await Promise.all([owed(new Set(ids)).catch(()=>NO_PERMISSION),listOf(read,names,'devoluciones',`customer_payments.${mine}`),...['trabajos','alquileres','cobros'].map(list=>listOf(read,names,list,mine))]);
  return {cliente:withoutEmpty(shape('clientes',found,names)[0]),estado_de_cuenta,trabajos,alquileres,cobros,devoluciones};
}
async function contributionOf(read:Reads,vehicleId:string,desde:string,hasta:string):Promise<Row>{
  const value=await read.rpc<Row>('vehicle_contribution',{vehicle_id:vehicleId,from_date:desde,cutoff:hasta});
  return {facturado:number(value.billedIncome),costos_directos:number(value.actualDirectCost),resultado:number(value.contribution)};
}
const RESULT_NOTE='Resultado = importes emitidos menos gastos directos del vehículo (taller, mantenimiento y gastos de sus alquileres). No descuenta gastos generales ni lo que costó el carro, y no incluye lo acordado sin emitir.';
export async function vehicleFile(read:Reads,names:Names,wanted:string,today:string):Promise<Row>{
  const {rows}=await readAll(read,'vehicles?select=*');const compact=(value:unknown):string=>plain(value).replace(/[^a-z0-9]/g,'');
  const label=(row:Row):string=>names.vehicles.get(String(row.id))??String(row.plate);
  const exact=rows.filter(row=>compact(row.plate)===compact(wanted)),words=plain(wanted).split(/\s+/).filter(Boolean);
  const found=exact.length?exact:rows.filter(row=>words.every(word=>plain(`${label(row)} ${row.year??''} ${row.color??''}`).includes(word)));
  if(found.length!==1)return pick(found.map(label),'vehículos');
  const id=String(found[0].id),mine=`vehicle_id=eq.${id}`;
  const [resultado,trabajos,alquileres,ocupado,gastos]=await Promise.all([contributionOf(read,id,'2000-01-01',today).then(value=>({...value,aclaracion:RESULT_NOTE})).catch(()=>NO_PERMISSION),
    ...['trabajos','alquileres','calendario','gastos'].map(list=>listOf(read,names,list,mine))]);
  return {vehiculo:withoutEmpty(shape('vehiculos',found,names)[0]),resultado_desde_siempre:resultado,trabajos,alquileres,ocupado,gastos_directos:gastos};
}
export async function rentalFile(read:Reads,names:Names,wanted:string,owed:(reservationId:string)=>Promise<unknown>):Promise<Row>{
  const folio=/^\s*(?:ALQ[-\s]*)?0*(\d{1,9})\s*$/i.exec(wanted)?.[1];if(!folio)return {error:'Indique el folio del alquiler, por ejemplo ALQ-00003.'};
  const rows=await read.get(`reservations?select=*&folio_number=eq.${folio}&limit=1`);if(!rows[0])return {error:'No existe ese alquiler.'};
  const id=String(rows[0].id),mine=`reservation_id=eq.${id}`;
  const [estado_de_pago,saldos,inspecciones,extras,contratos,gastos]=await Promise.all([read.rpc<unknown>('reservation_payment_status',{reservation_id:id}).catch(()=>NO_PERMISSION),owed(id).catch(()=>NO_PERMISSION),
    ...['inspecciones_alquiler','extras_alquiler','contratos','gastos'].map(list=>listOf(read,names,list,mine))]);
  return {alquiler:withoutEmpty(shape('alquileres',rows,names)[0]),estado_de_pago,saldos,inspecciones,extras,contratos,gastos};
}
const MAX_FLEET=80;
export async function fleetResults(read:Reads,names:Names,desde:string,hasta:string):Promise<Row>{
  const {rows}=await readAll(read,'vehicles?select=id,plate&in_rental_fleet=is.true');
  const results=await Promise.all(rows.slice(0,MAX_FLEET).map(async(car):Promise<Row>=>({vehiculo:names.vehicles.get(String(car.id))??car.plate,...await contributionOf(read,String(car.id),desde,hasta)})));
  return {desde,hasta,totales:Object.fromEntries(['facturado','costos_directos','resultado'].map(field=>[field,measure(results,field).suma])),vehiculos:results.sort((a,b)=>compare(b.resultado,a.resultado)),
    aclaracion:RESULT_NOTE,...(rows.length>MAX_FLEET?{aviso:`Se calcularon ${MAX_FLEET} de ${rows.length} vehículos.`}:{})};
}
