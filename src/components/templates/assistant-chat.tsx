'use client';
import {useEffect,useRef,useState,type FormEvent,type KeyboardEvent} from 'react';
import {ArrowUp,Plus} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {AssistantMessageView} from '@/components/organisms/assistant-message';
import {assistantExamples,messagesToSend,storeConversation,storedConversation,type AssistantMessage,type AssistantProposal,type AssistantSource,type ProposalState} from '@/controladores/assistant-conversation';
import type {DocumentContent} from '@/lib/documents/pdf';
import {createSupabaseBrowserClient} from '@/lib/supabase/client';
import styles from './assistant-chat.module.css';

interface AssistantResponse {configured:boolean;reply:string;sources?:AssistantSource[];proposal?:AssistantProposal;document?:DocumentContent;changed?:boolean;}
interface PendingRequest {history:AssistantMessage[];proposal?:AssistantProposal;}
const UNAVAILABLE='No se pudo consultar el asistente. Revise la conexión e intente de nuevo.';
const WAITING=['Consultando los datos…','Revisando los números…','Armando la respuesta…'];
const WAITING_STEP=6000;

// The service explains its own refusals in plain words; anything else is a connection problem.
async function failure(error:unknown):Promise<{code:string;message:string}>{
  const context=error&&typeof error==='object'&&'context' in error?error.context:undefined;
  if(context instanceof Response){
    const detail=await context.json().catch(()=>null) as {error?:{code?:string;message?:string}}|null;
    if(detail?.error?.message)return {code:detail.error.code??'',message:detail.error.message};
  }
  return {code:'',message:UNAVAILABLE};
}
function Waiting(){
  const [step,setStep]=useState(0);
  useEffect(()=>{const timer=setInterval(()=>setStep(value=>Math.min(value+1,WAITING.length-1)),WAITING_STEP);return()=>clearInterval(timer);},[]);
  return <p className={styles.status} role="status"><span aria-hidden="true"/>{WAITING[step]}</p>;
}

export function AssistantChat(){
  const {refresh}=useBusiness();const [user,setUser]=useState('');
  const [messages,setMessages]=useState<AssistantMessage[]>([]);const [states,setStates]=useState<Record<string,ProposalState>>({});
  const [input,setInput]=useState('');const [loading,setLoading]=useState(false);const [configured,setConfigured]=useState(true);const [error,setError]=useState('');
  const pending=useRef(false);const last=useRef<PendingRequest|null>(null);const end=useRef<HTMLDivElement>(null);const field=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{let active=true;void createSupabaseBrowserClient().auth.getSession().then(({data})=>{
    const id=data.session?.user.id;if(!active||!id)return;
    const saved=storedConversation(window.sessionStorage,id);if(saved){setMessages(saved.messages);setStates(saved.states);}setUser(id);
  });return()=>{active=false;};},[]);
  useEffect(()=>{if(user)storeConversation(window.sessionStorage,{user,messages,states});},[user,messages,states]);
  useEffect(()=>{if(messages.length)end.current?.scrollIntoView({block:'end'});},[messages,loading,error]);
  useEffect(()=>{const box=field.current;if(box){box.style.height='auto';box.style.height=`${Math.min(box.scrollHeight,140)}px`;}},[input]);

  async function request({history,proposal}:PendingRequest):Promise<void>{
    if(pending.current)return;
    pending.current=true;last.current={history,proposal};setLoading(true);setError('');
    try{
      const body={messages:messagesToSend(history),...(proposal?{confirm:{proposalId:proposal.id,token:proposal.token}}:{})};
      const {data,error:invokeError}=await createSupabaseBrowserClient().functions.invoke<AssistantResponse>('assistant',{body});
      if(invokeError||!data){
        const cause=await failure(invokeError);setError(cause.message);
        if(proposal&&cause.code==='INVALID_PROPOSAL'){setStates(current=>({...current,[proposal.id]:'expired'}));last.current=null;}
        return;
      }
      setConfigured(data.configured);if(!data.configured)return;
      if(proposal)setStates(current=>({...current,[proposal.id]:'confirmed'}));
      setMessages(current=>[...current,{role:'assistant',content:data.reply,sources:data.sources,proposal:data.proposal,document:data.document}]);
      // What was registered here must already be in the other screens when the person opens them.
      if(data.changed)void refresh().catch(()=>setError('Se registró, pero no se pudieron actualizar las pantallas. Use «Actualizar datos».'));
    }catch{setError(UNAVAILABLE);}
    finally{pending.current=false;setLoading(false);field.current?.focus();}
  }
  function send(value:string):void{
    const content=value.trim();if(!content||pending.current)return;
    const history:AssistantMessage[]=[...messages,{role:'user',content}];
    setMessages(history);setInput('');void request({history});
  }
  function reset():void{
    if(pending.current)return;
    setMessages([]);setStates({});setInput('');setError('');setConfigured(true);last.current=null;
  }
  function submit(event:FormEvent):void{event.preventDefault();send(input);}
  function onKeyDown(event:KeyboardEvent<HTMLTextAreaElement>):void{
    if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();send(input);}
  }

  const empty=messages.length===0;
  return <section className={styles.chat} aria-label="Asistente">
    <header className={styles.header}><h1>Asistente</h1>{!empty&&<button type="button" onClick={reset} disabled={loading}><Plus size={16}/>Nueva conversación</button>}</header>
    <div className={styles.conversation}>
      {empty&&<div className={styles.welcome}><h2>Pregunte por su negocio o registre dinero conversando</h2>
        <p>Consulta los datos al momento. Antes de guardar un gasto o un cobro, siempre le pide confirmación.</p>
        <div className={styles.examples}>{assistantExamples.map(group=><section key={group.title}><h3>{group.title}</h3>
          {group.items.map(question=><button key={question} type="button" onClick={()=>send(question)} disabled={loading}>{question}</button>)}</section>)}</div></div>}
      <div className={styles.messages} aria-live="polite" aria-relevant="additions text">
        {messages.map((message,index)=><AssistantMessageView key={index} message={message} busy={loading} state={message.proposal&&states[message.proposal.id]}
          onConfirm={()=>{if(message.proposal)void request({history:messages,proposal:message.proposal});}}
          onCancel={()=>{const id=message.proposal?.id;if(id)setStates(current=>({...current,[id]:'cancelled'}));}}/>)}
        {loading&&<Waiting/>}
        {!configured&&<p className={styles.notice} role="status">El asistente todavía no está activado. Pida al administrador que configure el servicio.</p>}
        {error&&<div className={styles.notice} role="alert">{error}{last.current&&<button type="button" onClick={()=>{if(last.current)void request(last.current);}}>Reintentar</button>}</div>}
        <div ref={end}/>
      </div>
    </div>
    <form onSubmit={submit} className={styles.form}><label className="sr-only" htmlFor="assistant-input">Escriba su consulta</label>
      <textarea ref={field} id="assistant-input" rows={1} maxLength={3900} value={input} onChange={event=>setInput(event.target.value)} onKeyDown={onKeyDown} placeholder="Ej. gasté 200 en llantas con tarjeta para la OT-1"/>
      <button type="submit" aria-label="Enviar consulta" disabled={loading||!input.trim()}><ArrowUp size={20}/></button></form>
  </section>;
}
