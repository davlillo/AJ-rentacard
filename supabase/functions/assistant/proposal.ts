export type ApplyPayload = {paymentId:string; documentId:string; amount:number; date:string};
export type CollectionPayload={documentId:string;customerId:string;amount:number;date:string;method:string;account:string};
export type ProposalAction='apply'|'collection'|'expense'|'general_expense'|'receipt';
type Envelope = {proposalId:string; action:ProposalAction; payload:unknown; userId:string; exp:number};
const LIFETIME=300;
const enc=new TextEncoder();
const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const unb64=(value:string)=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-value.length%4)%4)),c=>c.charCodeAt(0));
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const digest=async (value:string)=>hex(await crypto.subtle.digest('SHA-256',enc.encode(value)));
const key=async (secret:string)=>crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateApply(value:unknown):ApplyPayload {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('INVALID_PROPOSAL');
  const x=value as Record<string,unknown>;
  if (Object.keys(x).sort().join(',')!=='amount,date,documentId,paymentId' || typeof x.paymentId!=='string' || !uuid.test(x.paymentId) || typeof x.documentId!=='string' || !uuid.test(x.documentId) || typeof x.amount!=='number' || !Number.isFinite(x.amount) || x.amount<=0 || x.amount>999999999999.99 || Math.abs(x.amount*100-Math.round(x.amount*100))>1e-6 || typeof x.date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !Number.isFinite(Date.parse(x.date)) || new Date(x.date).toISOString().slice(0,10)!==x.date) throw new Error('INVALID_PROPOSAL');
  return {paymentId:x.paymentId,documentId:x.documentId,amount:x.amount,date:x.date};
}
export function validateCollection(value:unknown):CollectionPayload {
  if(!value || typeof value!=='object' || Array.isArray(value)) throw new Error('INVALID_PROPOSAL');
  const x=value as Record<string,unknown>;
  if(Object.keys(x).sort().join(',')!=='account,amount,customerId,date,documentId,method' || typeof x.customerId!=='string' || !uuid.test(x.customerId) || typeof x.account!=='string' || !x.account.trim() || x.account.length>200 || typeof x.method!=='string' || !['Efectivo','Transferencia','Tarjeta'].includes(x.method)) throw new Error('INVALID_PROPOSAL');
  validateApply({paymentId:x.customerId,documentId:x.documentId,amount:x.amount,date:x.date});
  return x as CollectionPayload;
}
// The proposal is frozen: action, data, person and expiry travel signed, and confirming it runs exactly that.
export async function seal(action:ProposalAction,payload:unknown,userId:string,secret:string,now=Date.now()):Promise<{id:string;token:string}> {
  const exp=Math.floor(now/1000)+LIFETIME;
  const proposalId=await digest(JSON.stringify({action,payload,userId,exp}));
  const encoded=b64(enc.encode(JSON.stringify({proposalId,action,payload,userId,exp} satisfies Envelope)));
  const signature=b64(new Uint8Array(await crypto.subtle.sign('HMAC',await key(secret),enc.encode(encoded))));
  return {id:proposalId,token:`${encoded}.${signature}`};
}
export async function unseal(token:string,proposalId:string,userId:string,secret:string,now=Date.now()):Promise<{action:ProposalAction;payload:unknown}> {
  try {
    const parts=token.split('.'); if(parts.length!==2 || !parts.every(s=>/^[A-Za-z0-9_-]+$/.test(s)) || b64(unb64(parts[0]))!==parts[0] || b64(unb64(parts[1]))!==parts[1]) throw 0;
    if(!await crypto.subtle.verify('HMAC',await key(secret),unb64(parts[1]),enc.encode(parts[0]))) throw 0;
    const body=JSON.parse(new TextDecoder().decode(unb64(parts[0]))) as Envelope;
    const seconds=Math.floor(now/1000);
    if(body.proposalId!==proposalId || body.userId!==userId || !Number.isInteger(body.exp) || body.exp<=seconds || body.exp>seconds+LIFETIME || body.proposalId!==await digest(JSON.stringify({action:body.action,payload:body.payload,userId,exp:body.exp}))) throw 0;
    return {action:body.action,payload:body.payload};
  } catch {throw new Error('INVALID_OR_EXPIRED_PROPOSAL');}
}
async function unsealAs<T>(action:ProposalAction,validate:(value:unknown)=>T,token:string,proposalId:string,userId:string,secret:string,now:number):Promise<T> {
  const opened=await unseal(token,proposalId,userId,secret,now);
  if(opened.action!==action) throw new Error('INVALID_OR_EXPIRED_PROPOSAL');
  try {return validate(opened.payload);} catch {throw new Error('INVALID_OR_EXPIRED_PROPOSAL');}
}
export async function createCollectionProposal(payload:CollectionPayload,userId:string,secret:string,now=Date.now()) {return seal('collection',validateCollection(payload),userId,secret,now);}
export async function verifyCollectionProposal(token:string,proposalId:string,userId:string,secret:string,now=Date.now()):Promise<CollectionPayload> {return unsealAs('collection',validateCollection,token,proposalId,userId,secret,now);}
export async function inspectCollection(documentId:string,amount:number,date:string,url:string,anon:string,authorization:string) {
  const headers={apikey:anon,Authorization:authorization,'Content-Type':'application/json'};
  const request=async(path:string,body:unknown)=>{const r=await fetch(`${url}/rest/v1/${path}`,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});if(!r.ok) throw new Error('CONSULTA_DENEGADA');return r.json();};
  if(await request('rpc/has_permission',{permission:'expenses.write'})!==true) throw new Error('PERMISSION_DENIED');
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/El_Salvador',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const rows=await request('rpc/receivables_at',{cutoff:day}); const document=rows.find((d:Record<string,unknown>)=>d.id===documentId);
  if(!document || Number(document.balance)<amount || Number(document.balance)<=0) throw new Error('PAYMENT_EXCEEDS_AVAILABLE_BALANCE');
  if(date>day || date<document.issued_on) throw new Error('INVALID_DATE');
  return document;
}
export async function createProposal(payload:ApplyPayload,userId:string,secret:string,now=Date.now()) {return seal('apply',validateApply(payload),userId,secret,now);}
export async function verifyProposal(token:string,proposalId:string,userId:string,secret:string,now=Date.now()):Promise<ApplyPayload> {return unsealAs('apply',validateApply,token,proposalId,userId,secret,now);}
export async function idempotencyKey(token:string):Promise<string> {
  const hash=await digest(token); return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
const REJECTIONS:Record<string,string>={
  BUDGET_VERSION_CHANGED:'El presupuesto cambió mientras preparaba el gasto. Pida la propuesta de nuevo.',
  EXTRA_PRICE_REQUIRED:'Falta indicar cuánto se le cobrará al cliente por el adicional.',
  QUOTE_NEEDS_EDITOR:'Ese presupuesto usa un cálculo especial; agregue el adicional desde Presupuestos.',
  ORDER_NOT_OPEN:'El trabajo ya se entregó y no admite adicionales para el cliente.',
  ORDER_NOT_FOUND:'No se encontró ese trabajo.',SUPPLIER_REQUIRED:'Falta indicar a qué proveedor se le debe la compra.',
  DELIVERY_ADJUSTMENT_REQUIRES_MANAGEMENT:'El trabajo ya se entregó: solo gerencia puede agregarle gastos.',
  INVALID_DATE:'Revise la fecha: no puede ser futura.',INVALID_AMOUNT:'Revise el importe: debe ser positivo y con dos decimales como máximo.',
  INTERNAL_VEHICLE_NOT_A_SALE:'El mantenimiento interno no recibe cobros de clientes.',IDEMPOTENCY_CONFLICT:'Esa propuesta ya se usó con otros datos. Pida una nueva.',
};
export function billingError(message:string):{status:number;message:string} {
  if(message.includes('PERMISSION_DENIED') || message.includes('42501')) return {status:403,message:'Ya no tiene permiso para aplicar este cobro.'};
  if(message.includes('PAYMENT_EXCEEDS_AVAILABLE_BALANCE')) return {status:400,message:'El importe supera el saldo disponible del recibo o del documento.'};
  if(message.includes('PAYMENT_CUSTOMER_MISMATCH')) return {status:400,message:'El recibo y el documento pertenecen a clientes distintos.'};
  if(message.includes('APPLICATION_PREDATES_PAYMENT')) return {status:400,message:'La fecha no puede ser anterior a la del recibo.'};
  if(message.includes('APPLICATION_PREDATES_DOCUMENT')) return {status:400,message:'La fecha no puede ser anterior a la del documento.'};
  const known=Object.entries(REJECTIONS).find(([code])=>message.includes(code)); if(known) return {status:400,message:known[1]};
  return {status:400,message:'No se pudo registrar el movimiento; no se guardó nada. Revise los datos e intente de nuevo.'};
}
export async function confirmApply(token:string,id:string,userId:string,secret:string,execute:(payload:ApplyPayload,key:string)=>Promise<unknown>) {
  const payload=await verifyProposal(token,id,userId,secret); return execute(payload,await idempotencyKey(token));
}
export async function inspectApply(payload:ApplyPayload,url:string,anon:string,authorization:string) {
  const headers={apikey:anon,Authorization:authorization,'Content-Type':'application/json'};
  async function request(path:string,body?:unknown) {
    const res=await fetch(`${url}/rest/v1/${path}`,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
    if(!res.ok) throw new Error('CONSULTA_DENEGADA'); return res.json();
  }
  const permitted=await request('rpc/has_permission',{permission:'expenses.write'});
  if(permitted!==true) throw new Error('PERMISSION_DENIED');
  const payments=await request(`customer_payments?select=id,folio_number,customer_id,paid_on,amount,account&id=eq.${payload.paymentId}&limit=1`);
  const payment=payments[0]; if(!payment) throw new Error('PAYMENT_NOT_FOUND');
  const diary=await request('rpc/cash_diary',{from_date:payment.paid_on,to_date:payment.paid_on,account_filter:null});
  const receipt=diary?.rows?.find((r:Record<string,unknown>)=>r.id===`receipt:${payload.paymentId}` && r.source_type==='receipt');
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/El_Salvador',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const documents=await request('rpc/receivables_at',{cutoff:day});
  const document=documents.find((d:Record<string,unknown>)=>d.id===payload.documentId);
  if(!receipt || !document || Number(receipt.unapplied_amount)<payload.amount || Number(document.balance)<payload.amount) throw new Error('PAYMENT_EXCEEDS_AVAILABLE_BALANCE');
  if(payment.customer_id!==document.customer_id && payment.customer_id!==document.current_customer_id) throw new Error('PAYMENT_CUSTOMER_MISMATCH');
  if(payload.date<payment.paid_on) throw new Error('APPLICATION_PREDATES_PAYMENT');
  if(payload.date<document.issued_on) throw new Error('APPLICATION_PREDATES_DOCUMENT');
  if(payload.date>day) throw new Error('INVALID_DATE');
  return {payment,receipt,document};
}
