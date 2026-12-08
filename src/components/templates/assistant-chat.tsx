'use client';

import {useEffect, useRef, useState, type FormEvent, type KeyboardEvent} from 'react';
import {ArrowUp} from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {createSupabaseBrowserClient} from '@/lib/supabase/client';
import type {DocumentContent} from '@/lib/documents/pdf';
import styles from './assistant-chat.module.css';

type Source = {label: string; href?: string};
type Proposal = {id: string; summary: string; fields: {label: string; value: string}[]; token: string};
type Message = {role: 'user' | 'assistant'; content: string; sources?: Source[]; proposal?: Proposal; document?: DocumentContent};
type AssistantResponse = {configured: boolean; reply: string; sources: Source[]; proposal?: Proposal; document?: DocumentContent};

const suggestions = [
  {label: 'Taller', question: '¿Qué trabajos hay en el taller y en qué etapa están?'},
  {label: 'Gastos', question: '¿Cuáles son los gastos recientes?'},
  {label: 'Alquileres activos', question: '¿Qué vehículos tengo alquilados?'},
  {label: 'Cuentas por cobrar', question: '¿Qué cuentas están pendientes de cobro?'},
];

function safeHref(href?: string) {
  if (!href) return undefined;
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  try { const url = new URL(href); return url.protocol === 'https:' || url.protocol === 'http:' ? href : undefined; } catch { return undefined; }
}

function DocumentCard({document}: {document: DocumentContent}) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    setDownloading(true);
    setError('');
    try {
      const pdf = await import('@/lib/documents/pdf');
      const bytes = await pdf.createBusinessPdf(document, await pdf.browserFont());
      const title = document.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'documento';
      const date = new Date(document.createdAt);
      const datePart = Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
      pdf.downloadPdf(pdf.bytesToBase64(bytes), `${title}-${datePart}.pdf`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo generar el PDF.');
    } finally {
      setDownloading(false);
    }
  }

  return <div className={styles.documentCard}>
    <div><strong>{document.title}</strong><p>{document.reference}</p></div>
    <button type="button" onClick={() => void download()} disabled={downloading}>{downloading ? 'Generando…' : 'Descargar PDF'}</button>
    {error && <p className={styles.documentError} role="alert">{error}</p>}
  </div>;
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
  useEffect(() => { const field = textarea.current; if (field) { field.style.height = 'auto'; field.style.height = `${Math.min(field.scrollHeight, 88)}px`; } }, [input]);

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
      setMessages(previous => [...previous, {role: 'assistant', content: data.reply, sources: data.sources ?? [], proposal: data.proposal, document: data.document}]);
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

  return <section className={styles.chat} aria-label="Consultas">
    <div className={styles.header}><button type="button" onClick={reset} disabled={loading}>Nueva</button></div>
    <div className={styles.workspace}>
      <div className={styles.main}>
        <div className={styles.conversation} ref={scrollArea}>
          {messages.length === 0 && <div className={styles.welcome}><h2>¿Qué querés saber de tu negocio?</h2><div className={styles.examples}>{suggestions.map(item => <button key={item.label} type="button" onClick={() => send(item.question)} disabled={loading}>{item.label}</button>)}</div></div>}
          <div className={styles.messages} aria-live="polite" aria-relevant="additions text">
            {messages.map((message, index) => <article key={index} className={`${styles.message} ${message.role === 'user' ? styles.user : styles.assistant}`}>
              <div className={styles.bubble}>{message.role === 'assistant' ? <div className={styles.markdown}><Markdown remarkPlugins={[remarkGfm]} components={{table: ({children, ...props}) => <div className={styles.tableScroll}><table {...props}>{children}</table></div>}}>{message.content.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '(ref. interna)')}</Markdown></div> : <p>{message.content}</p>}
                {!!message.sources?.length && <div className={styles.sources}>Fuentes: {message.sources.map((source, i) => {const href = safeHref(source.href); return <span key={i}>{i > 0 && ' · '}{href ? <a href={href} target={href.startsWith('/') ? undefined : '_blank'} rel={href.startsWith('/') ? undefined : 'noopener noreferrer'}>{source.label}</a> : source.label}</span>;})}</div>}
                {message.proposal && <div className={styles.proposal}><strong>Propuesta</strong><p>{message.proposal.summary}</p><dl>{message.proposal.fields.map((field, i) => <div key={i}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl><div className={styles.actions}>{cancelled.includes(message.proposal.id) ? <span>Cancelada</span> : resolved.includes(message.proposal.id) ? <span>Confirmada</span> : <><button className={styles.confirm} type="button" disabled={loading} onClick={() => { const proposal = message.proposal!; void request(messages, {proposalId: proposal.id, token: proposal.token}); }}>Confirmar</button><button className={styles.cancel} type="button" disabled={loading} onClick={() => setCancelled(previous => [...previous, message.proposal!.id])}>Cancelar</button></>}</div></div>}
                {message.document && <DocumentCard document={message.document}/>}
              </div>
            </article>)}
            {loading && <p className={styles.status} role="status">Consultando<span className={styles.dots} aria-hidden="true">...</span></p>}
            {!configured && <div className={styles.notice} role="status">El asistente no está configurado.</div>}
            {error && <div className={styles.notice} role="alert">{error} <button type="button" onClick={() => { const previous = lastRequest.current; if (previous) void request(previous.history, previous.confirm); }}>Reintentar</button></div>}
          </div>
        </div>
        <div className={styles.composer}><form onSubmit={submit} className={styles.form}><label className={styles.srOnly} htmlFor="assistant-input">Escribí tu consulta</label><textarea ref={textarea} id="assistant-input" rows={1} value={input} onChange={event => setInput(event.target.value)} onKeyDown={onKeyDown} placeholder="Escribí tu consulta…" disabled={loading} title="Enter para enviar; Shift + Enter para nueva línea"/><button type="submit" aria-label="Enviar consulta" disabled={loading || !input.trim()}><ArrowUp size={20}/></button></form></div>
      </div>

    </div>
  </section>;
}
