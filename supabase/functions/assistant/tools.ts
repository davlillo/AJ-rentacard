export const TOOL_NAMES = ['trabajos_taller','gastos','diario_hoy','cuentas_por_cobrar','vehiculos_disponibles','recibos_disponibles'] as const;
export type ToolName = typeof TOOL_NAMES[number];
const date = { type:'string', description:'Fecha ISO YYYY-MM-DD' };
const instant = { type:'string', description:'Fecha y hora ISO 8601 con zona horaria' };
const definitions: Record<ToolName, {description:string; properties:Record<string,unknown>; required:string[]}> = {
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
  if (name === 'gastos' || name === 'recibos_disponibles' || name === 'vehiculos_disponibles') {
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
  switch(v.name) {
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
  if (v.name==='recibos_disponibles') { const rows=(data as {rows?:Record<string,unknown>[]})?.rows; if(!Array.isArray(rows)) throw new Error('Datos inválidos'); data=rows.filter(x=>x.source_type==='receipt' && Number(x.unapplied_amount)>0).slice(0,50).map(x=>({id:String(x.id).replace(/^receipt:/,''),fecha:x.date,importe:x.amount,disponible:x.unapplied_amount,cliente:x.customer_id,folio:x.folio_number,cuenta:x.account})); }
  if (v.name==='cuentas_por_cobrar' && Array.isArray(data)) data=data.filter((x:Record<string,unknown>)=>Number(x.balance)>0).map((x:Record<string,unknown>)=>({id:x.id,folio:x.folio_number,order_id:x.order_id,customer_id:x.customer_id,due_on:x.due_on,balance:x.balance}));
  if (Array.isArray(data)) data=data.slice(0,50);
  const serialized=JSON.stringify(data);
  if (serialized.length>24000) throw new Error('Resultado demasiado grande; reduzca el alcance');
  return data;
}
