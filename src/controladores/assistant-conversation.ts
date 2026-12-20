import type {DocumentContent} from '../lib/documents/pdf';

export interface AssistantSource {label:string;href?:string;}
export interface AssistantProposal {id:string;summary:string;fields:{label:string;value:string}[];token:string;}
export type ProposalState='confirmed'|'cancelled'|'expired';
export interface AssistantMessage {
  role:'user'|'assistant';content:string;sources?:AssistantSource[];proposal?:AssistantProposal;document?:DocumentContent;
}
export interface ModelMessage {role:'user'|'assistant';content:string;}

// The limits of the service. A conversation never dies for being long: the oldest turns stop travelling.
const MAX_SENT=16,MAX_MESSAGE=3900,MAX_TOTAL=15000;
const CUT='\n[…]';
const clip=(text:string):string=>text.length<=MAX_MESSAGE?text:text.slice(0,MAX_MESSAGE-CUT.length)+CUT;
// What was proposed is part of the conversation: without it «sí, pero en efectivo» means nothing.
function spoken(message:AssistantMessage):string{
  if(!message.proposal)return message.content;
  return `${message.content}\n[Propuesta: ${message.proposal.summary}. ${message.proposal.fields.map(field=>`${field.label}: ${field.value}`).join('; ')}]`;
}
export function messagesToSend(history:readonly AssistantMessage[]):ModelMessage[]{
  const recent=history.slice(-MAX_SENT).map(message=>({role:message.role,content:clip(spoken(message))}));
  let total=recent.reduce((sum,message)=>sum+message.content.length,0);let start=0;
  while(total>MAX_TOTAL&&start<recent.length-1){total-=recent[start].content.length;start++;}
  return recent.slice(start);
}

const STORE='aj-asistente';
export interface StoredConversation {user:string;messages:AssistantMessage[];states:Record<string,ProposalState>;}
// Kept only in this browser tab and for the same person. A proposal never survives a reload: its signature
// is not stored, so it cannot be confirmed later by somebody else.
export function storeConversation(storage:Storage,value:StoredConversation):void{
  if(!value.messages.length){storage.removeItem(STORE);return;}
  const messages=value.messages.map(message=>message.proposal?{...message,proposal:{...message.proposal,token:''}}:message);
  try{storage.setItem(STORE,JSON.stringify({...value,messages}));}catch{storage.removeItem(STORE);}
}
export function storedConversation(storage:Storage,user:string):StoredConversation|null{
  try{
    const value=JSON.parse(storage.getItem(STORE)??'null') as StoredConversation|null;
    if(!value||value.user!==user||!Array.isArray(value.messages)){storage.removeItem(STORE);return null;}
    const open=value.messages.flatMap(message=>message.proposal&&!value.states?.[message.proposal.id]?[[message.proposal.id,'expired'] as const]:[]);
    return {...value,states:{...value.states,...Object.fromEntries(open)}};
  }catch{storage.removeItem(STORE);return null;}
}
export const proposalStateLabel:Record<ProposalState,string>={confirmed:'Registrado',cancelled:'Cancelado · no se registró',expired:'Venció · no se registró'};

export const assistantExamples=[
  {title:'Ver el dinero',items:['¿Cuánto debe haber en la caja y en el banco?','¿Cuánto entró y salió este mes, por medio de pago?','¿Quién me debe y cuánto?']},
  {title:'Cuidar el dinero',items:['¿Qué hago hoy primero para no perder dinero?','No me cuadra la caja','¿En qué trabajos gasté más de lo previsto?']},
  {title:'Conocer el negocio',items:['¿Qué vehículo me deja más?','¿Quién es mi mejor cliente?','¿Cómo registro un gasto que no estaba previsto?']},
  {title:'Registrar',items:['Quiero registrar un gasto','Un cliente me pagó']},
] as const;
