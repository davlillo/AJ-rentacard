export const TOOL_NAMES = ['trabajos_taller','gastos','diario_hoy','cuentas_por_cobrar','vehiculos_disponibles','recibos_disponibles','alquileres_activos','reservas','vehiculos','clientes','presupuestos','documentos','pagos','inventario','esquema','cuentas_caja','taller_orden','resumen_negocio'] as const;
export type ToolName = typeof TOOL_NAMES[number];
const date = { type:'string', description:'Fecha ISO YYYY-MM-DD' };
const instant = { type:'string', description:'Fecha y hora ISO 8601 con zona horaria' };
const definitions: Record<ToolName, {description:string; properties:Record<string,unknown>; required:string[]}> = {
  taller_orden:{description:'Detalle de una orden de taller por folio',properties:{folio:{type:'string'}},required:['folio']},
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
  gastos:{description:'Gastos dentro de un período',properties:{desde:date,hasta:date},required:['desde','hasta']},
  diario_hoy:{description:'Movimientos de caja de hoy',properties:{},required:[]},
  cuentas_por_cobrar:{description:'Documentos con saldo pendiente al día de hoy',properties:{},required:[]},
  recibos_disponibles:{description:'Recibos existentes y su saldo sin aplicar en un período',properties:{desde:date,hasta:date},required:['desde','hasta']},
  vehiculos_disponibles:{description:'Vehículos disponibles durante un intervalo',properties:{desde:instant,hasta:instant},required:['desde','hasta']},
};
export const toolDefinitions = TOOL_NAMES.map(name => ({type:'function',function:{name,description:definitions[name].description,parameters:{type:'object',properties:definitions[name].properties,required:definitions[name].required,additionalProperties:false}}}));
export function validateTool(name: string, args: unknown): {name:ToolName; args:Record<string,string>} {
  if (!TOOL_NAMES.includes(name as ToolName) || !args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Herramienta inválida');
  const def=definitions[name as ToolName], a=args as Record<string,unknown>;
  if (Object.keys(a).some(k=>!Object.hasOwn(def.properties,k)) || def.required.some(k=>typeof a[k] !== 'string')) throw new Error('Parámetros inválidos');
  if(name==='taller_orden' && (typeof a.folio!=='string' || !/^OT-\d+$/.test(a.folio))) throw new Error('Folio inválido');
  if (name === 'gastos' || name === 'recibos_disponibles' || name === 'vehiculos_disponibles' || name === 'resumen_negocio') {
    const from=String(a.desde), to=String(a.hasta);
    const pattern=name!=='vehiculos_disponibles' ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
    const start=Date.parse(from), end=Date.parse(to);
    if (!pattern.test(from) || !pattern.test(to) || !Number.isFinite(start) || !Number.isFinite(end) || (name!=='vehiculos_disponibles' && (new Date(start).toISOString().slice(0,10)!==from || new Date(end).toISOString().slice(0,10)!==to)) || end < start || (name==='vehiculos_disponibles' && end===start) || end-start > 366*86400000) throw new Error('Rango inválido');
  }
  return {name:name as ToolName,args:a as Record<string,string>};
}
export function today(): string { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/El_Salvador',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
export async function runTool(name:string, args:unknown, url:string, anonKey:string, authorization:string) {
  const v=validateTool(name,args); const day=today();
  let path='', body:Record<string,unknown>|undefined;
  if(v.name==='taller_orden' || v.name==='resumen_negocio') {
    async function read(path:string,body?:unknown):Promise<Record<string,unknown>[]> {
      const response=await fetch(`${url}/rest/v1/${path}`,{method:body?'POST':'GET',headers:{apikey:anonKey,Authorization:authorization,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
      if(!response.ok) throw new Error('No se pudieron consultar los datos o falta permiso');
      const rows=await response.json(); if(!Array.isArray(rows)||rows.length>200) throw new Error('Demasiados datos para un resumen completo'); return rows;
    }
    if(v.name==='taller_orden') {
      const folio=encodeURIComponent(v.args.folio);
      const [orden,tareas,costos,presupuestos]=await Promise.all([
        read(`work_orders?select=id,area,service,status,technician,estimate,due&id=eq.${folio}&limit=1`),
        read(`workshop_tasks?select=description,assignee_label,status&order_id=eq.${folio}&limit=201`),
        read(`workshop_costs?select=description,amount,disposition&order_id=eq.${folio}&limit=201`),
        read(`estimate_versions?select=folio_number,revision,status,snapshot&order_id=eq.${folio}&order=revision.desc&limit=201`)]);
      return {orden:orden[0]??null,tareas,costos,presupuestos:presupuestos.map(q=>({folio:q.folio_number,version:q.revision,estado:q.status,precio:(q.snapshot as Record<string,unknown>)?.total}))};
    }
    const [ingresos,egresos,documentos,ordenes,flota,stock]=await Promise.all([
      read(`customer_payments?select=amount&paid_on=gte.${v.args.desde}&paid_on=lte.${v.args.hasta}&limit=201`),
      read(`expenses?select=amount&date=gte.${v.args.desde}&date=lte.${v.args.hasta}&limit=201`),
      read('rpc/receivables_at',{cutoff:day}),read('work_orders?select=status&status=neq.Entregado&limit=201'),
      read('vehicles?select=status&limit=201'),read('stock_items?select=quantity&limit=201')]);
    const sum=(rows:Record<string,unknown>[],field:string)=>rows.reduce((total,row)=>total+Number(row[field]??0),0);
    const estados:Record<string,number>={}; for(const vehicle of flota) {const state=String(vehicle.status);estados[state]=(estados[state]??0)+1;}
    return {desde:v.args.desde,hasta:v.args.hasta,ingresos:sum(ingresos,'amount'),egresos:sum(egresos,'amount'),por_cobrar:sum(documentos,'balance'),ordenes_abiertas:ordenes.length,flota:estados,articulos_sin_existencias:stock.filter(x=>Number(x.quantity)===0).length,stock_bajo:'No hay mínimo de stock configurado'};
  }
  if(v.name==='cuentas_caja') {
    const counts=new Map<string,number>();
    for(const table of ['customer_payments','expenses','cash_entries']) {
      const res=await fetch(`${url}/rest/v1/${table}?select=account&limit=200`,{headers:{apikey:anonKey,Authorization:authorization},signal:AbortSignal.timeout(15000)});
      if(!res.ok) throw new Error('No se pudieron consultar todas las cuentas');
      const rows:Record<string,unknown>[]=await res.json();
      for(const row of rows) if(typeof row.account==='string' && row.account) counts.set(row.account,(counts.get(row.account)??0)+1);
    }
    return [...counts].map(([cuenta,conteo])=>({cuenta,conteo}));
  }
  if(v.name==='esquema') return {alquileres:'reservas entregadas, fechas y vehículo',reservas:'folio, cliente, vehículo, fechas y estado',vehiculos:'placa, marca, modelo, estado y propiedad',clientes:'nombre, documento y teléfono',taller:'orden, tareas y costos',presupuestos:'folio, orden, versión, costo, precio y estado',documentos:'folio, cliente, importe y saldo',pagos:'folio, importe, fecha y cuenta',inventario:'artículo y existencias'};
  switch(v.name) {
    case 'reservas': path='reservations?select=folio_number,starts_at,ends_at,status,rental_state,customer_snapshot,vehicle_snapshot&order=starts_at.desc&limit=50'; break;
    case 'vehiculos': path='vehicles?select=plate,brand,model,year,status,ownership,in_rental_fleet,readiness_hold&order=plate&limit=50'; break;
    case 'clientes': path='customers?select=name,document,phone,type&merged_into=is.null&order=name&limit=50'; break;
    case 'presupuestos': path='estimate_versions?select=folio_number,order_id,revision,status,snapshot,created_at&order=created_at.desc&limit=50'; break;
    case 'documentos': path='rpc/receivables_at'; body={cutoff:day}; break;
    case 'pagos': path='customer_payments?select=folio_number,paid_on,amount,method,account,customer_id&order=paid_on.desc&limit=50'; break;
    case 'inventario': path='stock_items?select=sku,name,unit,quantity,stock_value&order=name&limit=50'; break;
    case 'alquileres_activos': path='reservations?select=folio_number,starts_at,ends_at,status,rental_state,customer_snapshot,vehicle_snapshot&status=eq.Confirmada&rental_state=eq.Entregado&order=starts_at.desc&limit=50'; break;
    case 'trabajos_taller': path='work_orders?select=id,area,service,status,technician&status=neq.Entregado&order=created_at.desc&limit=50'; break;
    case 'gastos': path=`expenses?select=id,date,concept,category,amount,currency,disposition&date=gte.${v.args.desde}&date=lte.${v.args.hasta}&order=date.desc&limit=50`; break;
    case 'recibos_disponibles': path='rpc/cash_diary'; body={from_date:v.args.desde,to_date:v.args.hasta,account_filter:null}; break;
    case 'diario_hoy': path='rpc/cash_diary'; body={from_date:day,to_date:day,account_filter:null}; break;
    case 'cuentas_por_cobrar': path='rpc/receivables_at'; body={cutoff:day}; break;
    case 'vehiculos_disponibles': path='rpc/rental_alternatives'; body={starts_at:v.args.desde,ends_at:v.args.hasta}; break;
  }
  const res=await fetch(`${url}/rest/v1/${path}`,{method:body?'POST':'GET',headers:{apikey:anonKey,Authorization:authorization,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}) ,signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw new Error('No se pudieron consultar los datos o falta permiso');
  let data:unknown=await res.json();
  if ((v.name==='alquileres_activos' || v.name==='reservas') && Array.isArray(data)) data=data.map((x:Record<string,unknown>)=>{ const c=(x.customer_snapshot ?? {}) as Record<string,unknown>, car=(x.vehicle_snapshot ?? {}) as Record<string,unknown>; return {folio:x.folio_number,cliente:c.name,placa:car.plate,marca:car.brand,modelo:car.model,desde:x.starts_at,hasta:x.ends_at,estado:x.rental_state}; });
  if (v.name==='documentos' && Array.isArray(data)) data=data.map((x:Record<string,unknown>)=>({id:x.id,folio:x.folio_number,cliente:(x.customer_snapshot as Record<string,unknown> | undefined)?.name,importe:x.amount,saldo:x.balance,fecha:x.issued_on,vencimiento:x.due_on}));
  if (v.name==='presupuestos' && Array.isArray(data)) data=data.map((x:Record<string,unknown>)=>{const quote=(x.snapshot ?? {}) as Record<string,unknown>; return {folio:x.folio_number,orden:x.order_id,version:x.revision,estado:x.status,costo:quote.cost,precio:quote.total,fecha:x.created_at};});
  if (v.name==='recibos_disponibles') { const rows=(data as {rows?:Record<string,unknown>[]})?.rows; if(!Array.isArray(rows)) throw new Error('Datos inválidos'); data=rows.filter(x=>x.source_type==='receipt' && Number(x.unapplied_amount)>0).slice(0,50).map(x=>({id:String(x.id).replace(/^receipt:/,''),fecha:x.date,importe:x.amount,disponible:x.unapplied_amount,cliente:x.customer_id,folio:x.folio_number,cuenta:x.account})); }
  if (v.name==='cuentas_por_cobrar' && Array.isArray(data)) data=data.filter((x:Record<string,unknown>)=>Number(x.balance)>0).map((x:Record<string,unknown>)=>({id:x.id,folio:x.folio_number,order_id:x.order_id,customer_id:x.customer_id,due_on:x.due_on,balance:x.balance}));
  if (Array.isArray(data)) data=data.slice(0,50);
  const serialized=JSON.stringify(data);
  if (serialized.length>24000) throw new Error('Resultado demasiado grande; reduzca el alcance');
  return data;
}
