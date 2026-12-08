// @ts-ignore Deno requires explicit TypeScript extensions.
import { MAX_BODY, response, validateRequest } from './contract.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import { chat } from './openrouter.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import { billingError, confirmApply, verifyCollectionProposal, idempotencyKey } from './proposal.ts';
// @ts-ignore Deno globals are provided by the edge runtime.
const env = Deno.env;
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
function json(value:unknown,status=200) { return new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json'}}); }
function error(status:number,code:string,message:string) { return json({error:{code,message}},status); }
const buckets=new Map<string,{start:number;requests:number;tokens:number}>();
function allow(actor:string,tokens:number) {
  const now=Date.now(); for(const [k,v] of buckets) if(now-v.start>=60000) buckets.delete(k);
  const global=buckets.get('*') ?? {start:now,requests:0,tokens:0};
  const user=buckets.get(actor) ?? {start:now,requests:0,tokens:0};
  if(global.requests>=120 || user.requests>=12 || global.tokens+tokens>2220000 || user.tokens+tokens>555000) return false;
  for(const bucket of [global,user]) {bucket.requests++;bucket.tokens+=tokens;}
  buckets.set('*',global);buckets.set(actor,user);return true;
}
function audit(actor:string,model:string,tool:string,result:string,sourceIds:string[] = []) { console.log(JSON.stringify({event:'assistant',actor,time:new Date().toISOString(),tool,sourceIds,result,model})); }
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
    // Reserve conservatively for input, tool data and model output across three rounds.
    if(!allow(actor,185000)) {audit(actor,model,'request','rate_limited');return error(429,'RATE_LIMIT','Límite temporal alcanzado. Intente de nuevo en un minuto.');}
    const secret=env.get('ASSISTANT_PROPOSAL_SECRET');
    if(body.confirm) {
      if(!secret || secret.length<32) return error(503,'UNAVAILABLE','La confirmación no está configurada.');
      try {
        let sourceIds:string[]=[];
        let collection:Awaited<ReturnType<typeof verifyCollectionProposal>>|undefined;
        try {collection=await verifyCollectionProposal(body.confirm.token,body.confirm.proposalId,actor,secret);} catch { /* Existing receipt proposals have a different signed action. */ }
        if(collection) {
          const res=await fetch(`${url}/rest/v1/rpc/assistant_apply_collection`,{method:'POST',headers:{apikey:anon,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({payload:collection,idempotency_key:await idempotencyKey(body.confirm.token)}),signal:AbortSignal.timeout(15000)});
          if(!res.ok) {const detail=await res.json().catch(()=>({}));throw new Error(String(detail.message ?? detail.code ?? 'ERROR'));}
          const result=await res.json(); audit(actor,model,'collection','success');
          return json(response(`Se registró y aplicó el recibo al documento ${String(result.document_folio ?? '')}. Saldo restante: $${Number(result.balance).toFixed(2)}.`));
        }
        await confirmApply(body.confirm.token,body.confirm.proposalId,actor,secret,async (payload,key)=>{
          sourceIds=[payload.paymentId,payload.documentId];
          const res=await fetch(`${url}/rest/v1/rpc/execute_billing_command`,{method:'POST',headers:{apikey:anon,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({command:'apply',payload,idempotency_key:key}),signal:AbortSignal.timeout(15000)});
          if(!res.ok) {const detail=await res.json().catch(()=>({})); throw new Error(String(detail.message ?? detail.code ?? 'ERROR'));}
          return res.json();
        });
        audit(actor,model,'apply','success',sourceIds);
        return json(response('El recibo existente se aplicó al documento.'));
      } catch(e) {
        const message=e instanceof Error?e.message:''; audit(actor,model,'apply','denied');
        if(message==='INVALID_OR_EXPIRED_PROPOSAL') return error(400,'INVALID_PROPOSAL','La propuesta no es válida o ha caducado; solicite una nueva.');
        const mapped=billingError(message); return error(mapped.status,mapped.status===403?'FORBIDDEN':'APPLICATION_REJECTED',mapped.message);
      }
    }
    const key=env.get('OPENROUTER_API_KEY');
    if(!key) {audit(actor,model,'chat','unconfigured');return json({configured:false,reply:'El asistente no está configurado. Solicite al administrador que configure OpenRouter.',sources:[]});}
    const result=await chat(body.messages,key,model,url,anon,auth,actor,secret ?? '',(name,result,ids)=>audit(actor,model,name,result,ids));
    audit(actor,model,result.proposal?'proponer_cobro':'chat','success',result.sources.map(x=>x.href));
    return json({...response(result.reply,result.sources),...(result.proposal?{proposal:result.proposal}:{}),...('document' in result && result.document?{document:result.document}:{})});
  } catch(e) {
    if(actor) audit(actor,model,'request','error');
    if(e instanceof Error && e.message==='RATE_LIMIT') return error(429,'RATE_LIMIT','El servicio está ocupado. Intente de nuevo.');
    return error(503,'UNAVAILABLE','El asistente no está disponible en este momento.');
  }
});
