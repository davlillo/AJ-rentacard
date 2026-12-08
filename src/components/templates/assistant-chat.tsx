'use client';

import {useEffect, useRef, useState, type FormEvent, type KeyboardEvent} from 'react';
import {ArrowUp, ArrowRight, BookOpen, CarFront, Receipt, Wallet, Wrench} from 'lucide-react';
import {createSupabaseBrowserClient} from '@/lib/supabase/client';
import styles from './assistant-chat.module.css';

type Source = {label: string; href?: string};
type Proposal = {id: string; summary: string; fields: {label: string; value: string}[]; token: string};
type Message = {role: 'user' | 'assistant'; content: string; sources?: Source[]; proposal?: Proposal};
type AssistantResponse = {configured: boolean; reply: string; sources: Source[]; proposal?: Proposal};

const suggestions = [
  {label: 'Trabajos', icon: Wrench, question: '¿Qué trabajos hay en el taller y en qué etapa están?'},
  {label: 'Gastos', icon: Receipt, question: '¿Cuáles son los gastos recientes?'},
  {label: 'Diario', icon: BookOpen, question: '¿Qué movimientos hay en el diario de hoy?'},
  {label: 'Cobros', icon: Wallet, question: '¿Qué cuentas están pendientes de cobro?'},
  {label: 'Vehículos', icon: CarFront, question: '¿Qué vehículos están disponibles?'},
];

function safeHref(href?: string) {
  if (!href) return undefined;
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  try { const url = new URL(href); return url.protocol === 'https:' || url.protocol === 'http:' ? href : undefined; } catch { return undefined; }
}

export function AssistantChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState('');
  const [resolved, setResolved] = useState<string[]>([]);
  const [cancelled, setCancelled] = useState<string[]>([]);
  const pending = useRef(false);
  const lastRequest = useRef<{history: Message[]; confirm?: {proposalId: string; token: string}} | null>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (scrollArea.current) scrollArea.current.scrollTop = scrollArea.current.scrollHeight; }, [messages, loading, error, configured]);
  useEffect(() => { const field = textarea.current; if (field) { field.style.height = 'auto'; field.style.height = `${Math.min(field.scrollHeight, 78)}px`; } }, [input]);

  async function request(history: Message[], confirm?: {proposalId: string; token: string}) {
    if (pending.current) return;
    pending.current = true;
    lastRequest.current = {history, confirm};
    setLoading(true);
    setError('');
    try {
      const body = {messages: history.map(({role, content}) => ({role, content})), ...(confirm ? {confirm} : {})};
      const {data, error: invokeError} = await createSupabaseBrowserClient().functions.invoke<AssistantResponse>('assistant', {body});
      if (invokeError || !data || typeof data.configured !== 'boolean') throw new Error('assistant unavailable');
      if (!data.configured) { setConfigured(false); return; }
      setConfigured(true);
      if (confirm) setResolved(previous => [...previous, confirm.proposalId]);
      setMessages(previous => [...previous, {role: 'assistant', content: data.reply, sources: data.sources ?? [], proposal: data.proposal}]);
    } catch {
      setError('No se pudo consultar el asistente. Intentá de nuevo.');
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  function send(value: string) {
    const content = value.trim();
    if (!content || pending.current) return;
    const history: Message[] = [...messages, {role: 'user', content}];
    setMessages(history);
    setInput('');
    void request(history);
  }

  function reset() {
    if (pending.current) return;
    setMessages([]); setInput(''); setError(''); setConfigured(true); setResolved([]); setCancelled([]); lastRequest.current = null;
  }

  function submit(event: FormEvent) { event.preventDefault(); send(input); }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(input); }
  }

  return <section className={styles.chat} aria-labelledby="assistant-title">
    <header className={styles.header}><div><h1 id="assistant-title">Consultas</h1><p>Preguntá por taller, gastos, caja o cobros</p></div><button type="button" onClick={reset} disabled={loading}>Nueva</button></header>
    <div className={styles.workspace}>
      <div className={styles.main}>
        <div className={styles.conversation} ref={scrollArea}>
          {messages.length === 0 && <div className={styles.welcome}><h2>Hola. ¿Qué querés revisar?</h2><div className={styles.examples}>{suggestions.slice(0, 4).map(item => <button key={item.label} type="button" onClick={() => send(item.question)} disabled={loading}><item.icon size={18} aria-hidden="true"/><span>{item.question}</span><ArrowRight size={16} aria-hidden="true"/></button>)}</div></div>}
          <div className={styles.messages} aria-live="polite" aria-relevant="additions text">
            {messages.map((message, index) => <article key={index} className={`${styles.message} ${message.role === 'user' ? styles.user : styles.assistant}`}>
              {message.role === 'assistant' && <span className={styles.avatar} aria-hidden="true">AJ</span>}
              <div className={styles.bubble}><p>{message.content}</p>
                {!!message.sources?.length && <div className={styles.sources}><strong>Fuentes</strong><ul>{message.sources.map((source, i) => {const href = safeHref(source.href); return <li key={i}>{href ? <a href={href} target={href.startsWith('/') ? undefined : '_blank'} rel={href.startsWith('/') ? undefined : 'noopener noreferrer'}>{source.label} →</a> : source.label}</li>;})}</ul><div className={styles.contextLinks}>{message.sources.filter(source => /^\/(taller|cobros|libro-diario|vehiculos)(?:[/?#]|$)/.test(source.href ?? '')).filter((source, i, all) => all.findIndex(other => other.href === source.href) === i).map((source, i) => <a key={i} href={source.href}>Abrir {source.href!.split('/')[1].split('?')[0] === 'libro-diario' ? 'diario' : source.href!.split('/')[1].split('?')[0]}</a>)}</div></div>}
                {message.proposal && <div className={styles.proposal}><strong>Propuesta</strong><p>{message.proposal.summary}</p><dl>{message.proposal.fields.map((field, i) => <div key={i}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl><div className={styles.actions}>{cancelled.includes(message.proposal.id) ? <span>Cancelada</span> : resolved.includes(message.proposal.id) ? <span>Confirmada</span> : <><button className={styles.confirm} type="button" disabled={loading} onClick={() => { const proposal = message.proposal!; void request(messages, {proposalId: proposal.id, token: proposal.token}); }}>Confirmar</button><button className={styles.cancel} type="button" disabled={loading} onClick={() => setCancelled(previous => [...previous, message.proposal!.id])}>Cancelar</button></>}</div></div>}
              </div>
            </article>)}
            {loading && <p className={styles.status} role="status">Consultando<span className={styles.dots} aria-hidden="true">...</span></p>}
            {!configured && <div className={styles.notice} role="status"><strong>El asistente no está configurado</strong><p>Falta configurar OPENROUTER_API_KEY en la función.</p></div>}
            {error && <div className={styles.notice} role="alert">{error} <button type="button" onClick={() => { const previous = lastRequest.current; if (previous) void request(previous.history, previous.confirm); }}>Reintentar</button></div>}
          </div>
        </div>
        <div className={styles.composer}><div className={styles.chips} aria-label="Sugerencias">{suggestions.map(item => <button key={item.label} type="button" onClick={() => send(item.question)} disabled={loading}>{item.label}</button>)}</div><form onSubmit={submit} className={styles.form}><label className={styles.srOnly} htmlFor="assistant-input">Escribí tu consulta</label><textarea ref={textarea} id="assistant-input" rows={1} value={input} onChange={event => setInput(event.target.value)} onKeyDown={onKeyDown} placeholder="Escribí tu consulta…" title="Enter para enviar; Shift + Enter para nueva línea. Las acciones se ejecutan solo al confirmar"/><button type="submit" aria-label="Enviar consulta" disabled={loading || !input.trim()}><ArrowUp size={20}/></button></form></div>
      </div>

    </div>
  </section>;
}
