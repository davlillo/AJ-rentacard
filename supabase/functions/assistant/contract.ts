export const MAX_BODY = 32768;
export const MAX_MESSAGES = 20;
export type Message = { role: 'user' | 'assistant'; content: string };
export type RequestBody = { messages: Message[]; confirm?: { proposalId: string; token: string } };
export function validateRequest(value: unknown): RequestBody {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Solicitud inválida');
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(k => !['messages','confirm'].includes(k)) || !Array.isArray(v.messages) || v.messages.length < 1 || v.messages.length > MAX_MESSAGES) throw new Error('Mensajes inválidos');
  const messages = v.messages.map((m: unknown) => {
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('Mensaje inválido');
    const x = m as Record<string, unknown>;
    if (Object.keys(x).some(k => !['role','content'].includes(k)) || !['user','assistant'].includes(String(x.role)) || typeof x.content !== 'string' || !x.content.trim() || x.content.length > 4000) throw new Error('Mensaje inválido');
    return { role: x.role as Message['role'], content: x.content };
  });
  if (messages.reduce((n,m) => n + m.content.length, 0) > 16000) throw new Error('Conversación demasiado larga');
  let confirm: RequestBody['confirm'];
  if (v.confirm !== undefined) {
    const c = v.confirm as Record<string, unknown>;
    if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).some(k => !['proposalId','token'].includes(k)) || typeof c.proposalId !== 'string' || !c.proposalId || c.proposalId.length > 128 || typeof c.token !== 'string' || !c.token || c.token.length > 2048) throw new Error('Confirmación inválida');
    confirm = { proposalId: c.proposalId, token: c.token };
  }
  return { messages, ...(confirm ? {confirm} : {}) };
}
export function response(reply: string, sources: {label:string;href:string}[] = []) { return { configured: true, reply, sources }; }

export type AssistantDocument = {title:string; reference:string; createdAt:string; sections:{heading:string;lines:string[]}[]};
export function validateDocument(value:unknown):AssistantDocument {
  if(!value || typeof value!=='object' || Array.isArray(value)) throw new Error('DOCUMENTO_INVALIDO');
  const x=value as Record<string,unknown>;
  const clean=(v:unknown,max:number)=>typeof v==='string' && v.trim().length>0 && v.length<=max && !/[<>\u0000-\u001f\u007f]/.test(v) && !/\b(?:costo(?:s)?|cost|margen(?:es)?|unit_cost|proveedor(?:es)?)\b/i.test(v);
  if(!clean(x.title,120)||!clean(x.reference,120)||/contrato/i.test(String(x.title))||!Array.isArray(x.sections)||x.sections.length<1||x.sections.length>10) throw new Error('DOCUMENTO_INVALIDO');
  const sections=x.sections.map((entry:unknown)=>{if(!entry || typeof entry!=='object' || Array.isArray(entry)) throw new Error('DOCUMENTO_INVALIDO'); const e=entry as Record<string,unknown>; if(!clean(e.heading,80)||!Array.isArray(e.lines)||e.lines.length>30||e.lines.some((line:unknown)=>!clean(line,200))) throw new Error('DOCUMENTO_INVALIDO'); return {heading:e.heading as string,lines:e.lines as string[]};});
  const createdAt=x.createdAt===undefined?new Date().toISOString():x.createdAt;
  if(typeof createdAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(createdAt)||!Number.isFinite(Date.parse(createdAt))) throw new Error('DOCUMENTO_INVALIDO');
  return {title:x.title as string,reference:x.reference as string,createdAt,sections};
}
