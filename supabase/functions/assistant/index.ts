// @ts-ignore Deno requires explicit TypeScript extensions.
import { MAX_BODY, response, validateRequest } from './contract.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import { chat, jobSource, type Source } from './openrouter.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import { billingError, idempotencyKey, unseal, validateApply, validateCollection, type ProposalAction } from './proposal.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import { expenseResult, money } from './expense-action.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import { reader } from './tools.ts';
// @ts-ignore Deno globals are provided by the edge runtime.
const env = Deno.env;
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
function json(value:unknown,status=200) { return new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json'}}); }
function error(status:number,code:string,message:string) { return json({error:{code,message}},status); }
const WINDOW=60000, USER_LIMIT=15, GLOBAL_LIMIT=120;
const buckets=new Map<string,{start:number;requests:number}>();
function allow(actor:string) {
  const now=Date.now(); for(const [k,v] of buckets) if(now-v.start>=WINDOW) buckets.delete(k);
  const global=buckets.get('*') ?? {start:now,requests:0}, user=buckets.get(actor) ?? {start:now,requests:0};
  if(global.requests>=GLOBAL_LIMIT || user.requests>=USER_LIMIT) return false;
  buckets.set('*',{...global,requests:global.requests+1});buckets.set(actor,{...user,requests:user.requests+1});return true;
}
function audit(actor:string,model:string,tool:string,result:string,sourceIds:string[] = []) { console.log(JSON.stringify({event:'assistant',actor,time:new Date().toISOString(),tool,sourceIds,result,model})); }
type Row=Record<string,unknown>;
// The existing command of each confirmed action. The person's own session runs it: the database checks the permission again.
const COMMANDS:Record<ProposalAction,(payload:unknown)=>{path:string;body:Row}>={
  apply:payload=>({path:'execute_billing_command',body:{command:'apply',payload:validateApply(payload)}}),
  collection:payload=>({path:'assistant_apply_collection',body:{payload:validateCollection(payload)}}),
  receipt:payload=>({path:'record_linked_receipt',body:{payload}}),
  expense:payload=>({path:'record_workshop_expense',body:{payload}}),
  general_expense:payload=>({path:'record_linked_expense',body:{payload}}),
};
async function confirmProposal(confirm:{proposalId:string;token:string},actor:string,secret:string,url:string,anon:string,auth:string):Promise<{action:ProposalAction;reply:string;sources:Source[]}> {
  const {action,payload}=await unseal(confirm.token,confirm.proposalId,actor,secret);
  if(!Object.hasOwn(COMMANDS,action)) throw new Error('INVALID_OR_EXPIRED_PROPOSAL');
  const {path,body}=COMMANDS[action](payload), data=payload as Row;
  const res=await fetch(`${url}/rest/v1/rpc/${path}`,{method:'POST',headers:{apikey:anon,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({...body,idempotency_key:await idempotencyKey(confirm.token)}),signal:AbortSignal.timeout(20000)});
  if(!res.ok) {const detail=await res.json().catch(()=>({}));throw new Error(String(detail.message ?? detail.code ?? 'ERROR'));}
  const result=await res.json() as Row, diary={label:'Libro diario',href:'/libro-diario/'}, collections={label:'Cobros',href:'/cobros/'};
  const job=typeof data.orderId==='string'?[jobSource(data.orderId,action==='expense'?'Trabajo':'Cobros')]:[];
  if(action==='expense' || action==='general_expense') return {action,reply:await expenseResult(reader(url,anon,auth),data),sources:[...job,diary]};
  if(action==='collection') return {action,reply:`Listo, registré el cobro de **${money(data.amount)}**. ${Number(result.balance)>0?`Queda debiendo **${money(result.balance)}**.`:'El documento quedó pagado.'}`,sources:[collections,diary]};
  if(action==='receipt') return {action,reply:`Listo, registré el anticipo de **${money(data.amount)}**. Queda a favor del cliente; cuando se emita el importe, aplíquelo en Cobros.`,sources:[...job,collections,diary]};
  return {action,reply:`Listo, apliqué **${money(data.amount)}** del recibo al documento. No es un ingreso nuevo.`,sources:[collections]};
}
// @ts-ignore Deno globals are provided by the edge runtime.
Deno.serve(async (req:Request) => {
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST') return error(400,'INVALID_REQUEST','Se requiere POST.');
  const auth=req.headers.get('Authorization');
  if(!auth || !/^Bearer\s+\S+$/i.test(auth)) return error(401,'UNAUTHORIZED','Inicie sesión para usar el asistente.');
  const url=env.get('SUPABASE_URL'), anon=env.get('SUPABASE_ANON_KEY');
  if(!url || !anon) return error(503,'UNAVAILABLE','El servicio no está disponible.');
  let actor='', model=env.get('OPENROUTER_MODEL') || 'openai/gpt-4o-mini';
  try {
    const user=await fetch(`${url}/auth/v1/user`,{headers:{Authorization:auth,apikey:anon},signal:AbortSignal.timeout(10000)});
    if(user.status===401 || user.status===403) return error(401,'UNAUTHORIZED','La sesión no es válida.');
    if(!user.ok) return error(503,'UNAVAILABLE','No se pudo validar la sesión.');
    const identity=await user.json(); if(typeof identity.id!=='string') return error(401,'UNAUTHORIZED','La sesión no es válida.'); actor=identity.id;
    if(Number(req.headers.get('content-length') || 0)>MAX_BODY) return error(400,'INVALID_REQUEST','Solicitud demasiado grande.');
    const bytes=await req.arrayBuffer();
    if(bytes.byteLength>MAX_BODY) return error(400,'INVALID_REQUEST','Solicitud demasiado grande.');
    let body;
    try { body=validateRequest(JSON.parse(new TextDecoder().decode(bytes))); } catch { return error(400,'INVALID_REQUEST','Solicitud o mensajes inválidos.'); }
    // A confirmation costs nothing and its signature expires: the limit only protects the paid questions.
    if(!body.confirm && !allow(actor)) {audit(actor,model,'request','rate_limited');return error(429,'RATE_LIMIT','Hizo muchas consultas seguidas. Espere un minuto y continúe.');}
    const secret=env.get('ASSISTANT_PROPOSAL_SECRET');
    if(body.confirm) {
      if(!secret || secret.length<32) return error(503,'UNAVAILABLE','La confirmación no está configurada.');
      try {
        const done=await confirmProposal(body.confirm,actor,secret,url,anon,auth);
        audit(actor,model,done.action,'success');
        return json({...response(done.reply,done.sources),changed:true});
      } catch(e) {
        const message=e instanceof Error?e.message:''; audit(actor,model,'confirm','denied');
        if(message==='INVALID_OR_EXPIRED_PROPOSAL') return error(400,'INVALID_PROPOSAL','La propuesta ya venció (dura 5 minutos). No se registró nada; pídala de nuevo.');
        const mapped=billingError(message); return error(mapped.status,mapped.status===403?'FORBIDDEN':'REJECTED',mapped.message);
      }
    }
    const key=env.get('OPENROUTER_API_KEY');
    if(!key) {audit(actor,model,'chat','unconfigured');return json({configured:false,reply:'El asistente no está configurado. Solicite al administrador que configure OpenRouter.',sources:[]});}
    const result=await chat(body.messages,key,model,url,anon,auth,actor,secret ?? '',(name,result,ids)=>audit(actor,model,name,result,ids));
    audit(actor,model,result.proposal?'proposal':'chat','success',result.sources.map(x=>x.href));
    return json({...response(result.reply,result.sources),...(result.proposal?{proposal:result.proposal}:{}),...(result.document?{document:result.document}:{})});
  } catch(e) {
    if(actor) audit(actor,model,'request',e instanceof Error && /^[A-Z_0-9]{1,40}$/.test(e.message)?e.message:'error');
    if(e instanceof Error && e.message==='RATE_LIMIT') return error(429,'RATE_LIMIT','El servicio está ocupado. Intente de nuevo en un minuto.');
    if(e instanceof Error && e.message==='TIMEOUT') return error(504,'TIMEOUT','La consulta tardó demasiado. Pruebe con un período más corto o una pregunta más concreta.');
    return error(503,'UNAVAILABLE','El asistente no está disponible en este momento.');
  }
});
