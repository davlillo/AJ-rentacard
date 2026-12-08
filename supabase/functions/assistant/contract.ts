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
