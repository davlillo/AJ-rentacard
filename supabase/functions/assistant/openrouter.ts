// @ts-ignore Deno requires explicit TypeScript extensions.
import {bounded,reader,runTool,toolDefinitions} from './tools.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {billingError} from './proposal.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {validateDocument,type AssistantDocument} from './contract.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {actionDefinitions,ACTION_TOOLS,systemPrompt} from './prompt.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {proposeExpense,type ActionContext,type Outcome,type Proposal} from './expense-action.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {proposeCollection} from './collection-action.ts';
type ChatMessage = Record<string, unknown>;
const uuidPattern=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export function humanData(value:unknown):unknown {
  if(typeof value==='string') return value.replace(uuidPattern,'[identificador oculto]');
  if(Array.isArray(value)) return value.map(humanData);
  if(value && typeof value==='object') { const row=value as Record<string,unknown>; const entries=Object.entries(row).filter(([key])=>!/(?:^|_)(?:id|ids)$/.test(key) && !/Id$/.test(key)).map(([key,v])=>[key,humanData(v)]); if(typeof row.id==='string' && /^(?:OT|EG)-\d+$/.test(row.id) && !('folio' in row)) entries.push(['folio',row.id]); return Object.fromEntries(entries); }
  return value;
}


const MAX_ROUNDS=8, MAX_CALLS=6, MAX_CONTEXT=70000, CALL_TIMEOUT=45000, TOTAL_TIME=120000, RETRY_WAIT=1500;
type ToolCall={id:string;function:{name:string;arguments:string}};
type AuditTool=(name:string,result:string,ids:string[])=>void;
export interface Source {label:string;href:string;}
export interface ChatResult {reply:string;sources:Source[];proposal?:Proposal;document?:AssistantDocument;}

const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
// One retry for a passing failure of the provider. A second failure is reported, never hidden.
async function complete(key:string,body:Record<string,unknown>,deadline:number):Promise<ChatMessage> {
  for(let attempt=0;;attempt++) {
    const left=deadline-Date.now(); if(left<2000) throw new Error('TIMEOUT');
    let res:Response|undefined;
    try {res=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(Math.min(left,CALL_TIMEOUT))});}
    catch {if(attempt) throw new Error('TIMEOUT');}
    if(res?.ok) {
      const choice=(await res.json().catch(()=>null))?.choices?.[0];
      if(choice?.message && !choice.error && choice.finish_reason!=='error') return choice.message;
    } else if(res && res.status!==429 && res.status<500) throw new Error(`PROVIDER_${res.status}`);
    if(attempt) throw new Error(res?.status===429?'RATE_LIMIT':'PROVIDER_ERROR');
    await wait(RETRY_WAIT);
  }
}
// Old readings leave the context before the conversation does: the model can always read them again.
export function fitContext(context:ChatMessage[],limit=MAX_CONTEXT):ChatMessage[] {
  let size=JSON.stringify(context).length; if(size<=limit) return context;
  const lastRound=context.findLastIndex(message=>Array.isArray(message.tool_calls));
  return context.map((message,index)=>{
    if(size<=limit || message.role!=='tool' || index>lastRound) return message;
    const shorter={...message,content:'{"aviso":"Consulta anterior retirada por espacio; vuelva a consultar si la necesita."}'};
    size-=JSON.stringify(message).length-JSON.stringify(shorter).length; return shorter;
  });
}
const SOURCES:Record<string,Source>={saldo_cuentas:{label:'Libro diario',href:'/libro-diario/'},cuentas_caja:{label:'Libro diario',href:'/libro-diario/'},dinero_periodo:{label:'Libro diario',href:'/libro-diario/'},movimientos:{label:'Libro diario',href:'/libro-diario/'},
  gastos:{label:'Libro diario',href:'/libro-diario/'},diario_hoy:{label:'Libro diario',href:'/libro-diario/'},resumen_negocio:{label:'Resumen del negocio',href:'/inicio/'},ganancia_trabajos:{label:'Resumen del negocio',href:'/inicio/'},
  dinero_por_revisar:{label:'Resumen del negocio',href:'/inicio/'},proveedores_por_pagar:{label:'Resumen del negocio',href:'/inicio/'},trabajos_taller:{label:'Taller',href:'/taller/'},reservas:{label:'Alquileres',href:'/alquileres/'},
  alquileres_activos:{label:'Alquileres',href:'/alquileres/'},vehiculos:{label:'Vehículos',href:'/vehiculos/'},vehiculos_disponibles:{label:'Vehículos',href:'/vehiculos/'},clientes:{label:'Clientes',href:'/clientes/'},
  presupuestos:{label:'Presupuestos',href:'/presupuestos/'},documentos:{label:'Cobros',href:'/cobros/'},pagos:{label:'Cobros',href:'/cobros/'},cuentas_por_cobrar:{label:'Cobros',href:'/cobros/'},recibos_disponibles:{label:'Cobros',href:'/cobros/'},inventario:{label:'Inventario',href:'/inventario/'},
  ficha_cliente:{label:'Clientes',href:'/clientes/'},ficha_vehiculo:{label:'Vehículos',href:'/vehiculos/'},resultado_vehiculos:{label:'Vehículos',href:'/vehiculos/'},ficha_alquiler:{label:'Alquileres',href:'/alquileres/'}};
const LIST_SOURCES:Record<string,string>={clientes:'clientes',vehiculos:'vehiculos',trabajos:'trabajos_taller',tareas:'trabajos_taller',costos_trabajo:'trabajos_taller',inspecciones_taller:'trabajos_taller',entregas_taller:'trabajos_taller',tarifas_taller:'trabajos_taller',
  alquileres:'reservas',inspecciones_alquiler:'reservas',extras_alquiler:'reservas',contratos:'reservas',presupuestos:'presupuestos',partidas:'presupuestos',cobros:'pagos',documentos:'documentos',descuentos:'documentos',devoluciones:'movimientos',gastos:'gastos',movimientos_caja:'movimientos',inventario:'inventario',movimientos_inventario:'inventario',compras_inventario:'inventario'};
export function jobSource(folio:string,section=''):Source {
  const digits=folio.replace(/\D/g,'').replace(/^0+/,'');
  return {label:`OT-${digits.padStart(5,'0')}`,href:`/taller/ingreso/?id=OT-${digits}${section?`&seccion=${encodeURIComponent(section)}`:''}`};
}
function sourceOf(name:string,args:Record<string,unknown>,data:unknown):Source|undefined {
  if(!data || (Array.isArray(data) && !data.length) || (typeof data==='object' && 'error' in data)) return undefined;
  if((name==='presupuesto_vs_gastado' || name==='taller_orden') && typeof args.folio==='string') return jobSource(args.folio,name==='taller_orden'?'':'Trabajo');
  return SOURCES[name==='consultar_datos'?LIST_SOURCES[String(args.lista)]:name];
}
const addSource=(sources:Source[],source?:Source):Source[]=>!source||sources.some(item=>item.href===source.href)?sources:[...sources,source].slice(0,5);
const clean=(value:string)=>value.slice(0,8000).replace(uuidPattern,'').trim();

interface Session {url:string;anonKey:string;authorization:string;userId:string;secret:string;messages:ChatMessage[];auditTool:AuditTool;}
function parseArguments(call:ToolCall):Record<string,unknown>|null {
  if(call.function.arguments.length>6000) return null;
  try {const value=JSON.parse(call.function.arguments||'{}'); return value && typeof value==='object' && !Array.isArray(value)?value:null;} catch {return null;}
}
async function read(call:ToolCall,session:Session):Promise<{content:string;source?:Source}> {
  const name=call.function.name, args=parseArguments(call);
  let data:unknown;
  try {if(!args) throw new Error('INVALID'); data=await runTool(name,args,session.url,session.anonKey,session.authorization);}
  catch(cause) {data={error:`${cause instanceof Error?cause.message:'Consulta no disponible'}. Revise los parámetros o pruebe otra consulta.`};}
  const failed=typeof data==='object' && data!==null && 'error' in data;
  session.auditTool(name,failed?'denied':'success',Array.isArray(data)?data.map((row:Record<string,unknown>)=>String(row?.id ?? '')).filter(Boolean).slice(0,50):[]);
  let content:string; try {content=JSON.stringify(bounded(humanData(data)));} catch {content='{"error":"Resultado demasiado grande; acote la consulta."}';}
  return {content,source:sourceOf(name,args??{},data)};
}
// A proposal or a question ends the turn: from there on the person decides, not the model.
async function act(call:ToolCall,session:Session,consulted:boolean):Promise<{result:Omit<ChatResult,'sources'>}|{content:string}> {
  const name=call.function.name, args=parseArguments(call);
  if(!args) return {content:'{"error":"Parámetros inválidos."}'};
  const spoken=session.messages.filter(message=>message.role==='user').map(message=>String(message.content));
  if(name==='crear_documento') {
    if(/\bcontrat(?:o|os)\b/i.test(spoken.at(-1) ?? '')) return {result:{reply:'El contrato se descarga desde el folio del alquiler, en Alquileres.'}};
    if(!consulted) return {content:'{"error":"Consulte primero los datos del documento."}'};
    try {const document=validateDocument(args); if(JSON.stringify(document).match(uuidPattern)) throw new Error('DOCUMENTO_INVALIDO'); return {result:{reply:'Preparé el documento. Revíselo antes de compartirlo.',document}};}
    catch {return {content:'{"error":"Documento inválido: sin costos, proveedores ni HTML; máximo 10 secciones de 30 líneas."}'};}
  }
  if(!session.secret || session.secret.length<32) return {result:{reply:'Por ahora solo puedo consultar: falta que el administrador active las confirmaciones del asistente.'}};
  const context:ActionContext={read:reader(session.url,session.anonKey,session.authorization),userId:session.userId,secret:session.secret,userText:spoken.join('\n')};
  try {
    const outcome:Outcome=name==='proponer_gasto'?await proposeExpense(args,context):await proposeCollection(args,context,{url:session.url,anon:session.anonKey,authorization:session.authorization});
    session.auditTool(name,'ask' in outcome?'question':'proposed',[]);
    return {result:'ask' in outcome?{reply:outcome.ask}:outcome};
  } catch(cause) {session.auditTool(name,'denied',[]);return {result:{reply:billingError(cause instanceof Error?cause.message:'').message}};}
}
export async function chat(messages:ChatMessage[],key:string,model:string,url:string,anonKey:string,authorization:string,userId:string,secret:string,auditTool:AuditTool=()=>{}):Promise<ChatResult> {
  const session:Session={url,anonKey,authorization,userId,secret,messages,auditTool};
  const deadline=Date.now()+TOTAL_TIME, tools=[...toolDefinitions,...actionDefinitions];
  let context:ChatMessage[]=[{role:'system',content:systemPrompt()},...messages];let sources:Source[]=[];
  for(let round=0;round<MAX_ROUNDS;round++) {
    const last=round===MAX_ROUNDS-1; context=fitContext(context);
    const message=await complete(key,{model,messages:context,tools,tool_choice:last?'none':'auto',max_tokens:2500,temperature:0.2,reasoning:{effort:'medium'}},deadline);
    const calls=(Array.isArray(message.tool_calls)?message.tool_calls as ToolCall[]:[]).filter(call=>typeof call?.id==='string' && typeof call.function?.name==='string' && typeof call.function.arguments==='string');
    if(!calls.length || last) {
      const reply=typeof message.content==='string'?clean(message.content):'';
      if(reply) return {reply,sources};
      if(last) break;
      context=[...context,{role:'user',content:'Responda ahora con lo que ya consultó.'}]; continue;
    }
    const accepted=calls.slice(0,MAX_CALLS);
    context=[...context,{...message,tool_calls:accepted}];
    const action=accepted.find(call=>(ACTION_TOOLS as readonly string[]).includes(call.function.name));
    const readings=await Promise.all(accepted.filter(call=>call!==action).map(async call=>(ACTION_TOOLS as readonly string[]).includes(call.function.name)
      ?{call,content:'{"error":"Una sola propuesta por respuesta."}',source:undefined}:{call,...await read(call,session)}));
    for(const reading of readings) sources=addSource(sources,reading.source);
    const outcome=action?await act(action,session,sources.length>0):undefined;
    if(outcome && 'result' in outcome) return {...outcome.result,sources};
    context=[...context,...accepted.map(call=>({role:'tool',tool_call_id:call.id,content:call===action?(outcome as {content:string}).content:readings.find(reading=>reading.call===call)!.content}))];
  }
  return {reply:'Consulté los datos, pero no logré armar la respuesta. Pruebe con una pregunta más concreta, por ejemplo un folio o un período.',sources};
}
