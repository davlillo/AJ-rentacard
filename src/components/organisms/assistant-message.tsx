'use client';
import {useState} from 'react';
import Link from 'next/link';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {Check,FileDown} from 'lucide-react';
import {proposalStateLabel,type AssistantMessage,type AssistantProposal,type AssistantSource,type ProposalState} from '@/controladores/assistant-conversation';
import type {DocumentContent} from '@/lib/documents/pdf';
import styles from './assistant-message.module.css';

const internalId=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const isInternal=(href?:string):href is string=>!!href&&href.startsWith('/')&&!href.startsWith('//');

function DocumentCard({document}:{document:DocumentContent}){
  const [downloading,setDownloading]=useState(false);const [error,setError]=useState('');
  async function download():Promise<void>{
    setDownloading(true);setError('');
    try{
      const pdf=await import('@/lib/documents/pdf');const bytes=await pdf.createBusinessPdf(document,await pdf.browserFont());
      const title=document.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'documento';
      const date=new Date(document.createdAt);const day=(Number.isNaN(date.getTime())?new Date():date).toISOString().slice(0,10);
      pdf.downloadPdf(pdf.bytesToBase64(bytes),`${title}-${day}.pdf`);
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo generar el PDF.');}
    finally{setDownloading(false);}
  }
  return <div className={styles.document}><div><strong>{document.title}</strong><p>{document.reference}</p></div>
    <button type="button" onClick={()=>void download()} disabled={downloading}><FileDown size={16}/>{downloading?'Generando…':'Descargar PDF'}</button>
    {error&&<p className={styles.error} role="alert">{error}</p>}</div>;
}

function ProposalCard({proposal,state,busy,onConfirm,onCancel}:{proposal:AssistantProposal;state?:ProposalState;busy:boolean;onConfirm:()=>void;onCancel:()=>void;}){
  return <section className={styles.proposal} data-state={state??'open'} aria-label={proposal.summary}>
    <h3>{proposal.summary}</h3>
    <dl>{proposal.fields.map(field=><div key={field.label} data-money={field.label==='Importe'||undefined}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
    {state?<p className={styles.state}>{state==='confirmed'&&<Check size={16}/>}{proposalStateLabel[state]}</p>:
      <div className={styles.actions}><button className={styles.confirm} type="button" disabled={busy} onClick={onConfirm}>Confirmar y registrar</button>
        <button className={styles.cancel} type="button" disabled={busy} onClick={onCancel}>Cancelar</button></div>}
  </section>;
}

function Sources({sources}:{sources:AssistantSource[]}){
  const links=sources.filter(source=>isInternal(source.href));
  return links.length?<nav className={styles.sources} aria-label="Pantallas relacionadas">{links.map(source=><Link key={source.href} href={source.href!}>{source.label}</Link>)}</nav>:null;
}

export function AssistantMessageView({message,state,busy,onConfirm,onCancel}:{message:AssistantMessage;state?:ProposalState;busy:boolean;onConfirm:()=>void;onCancel:()=>void;}){
  if(message.role==='user')return <article className={styles.user}><p>{message.content}</p></article>;
  return <article className={styles.assistant}>
    <div className={styles.markdown}><Markdown remarkPlugins={[remarkGfm]} components={{
      table:({node:_node,children,...props})=><div className={styles.table} tabIndex={0} role="region" aria-label="Tabla de la respuesta"><table {...props}>{children}</table></div>,
      a:({href,children})=>isInternal(href)?<Link href={href}>{children}</Link>:<span>{children}</span>,
      img:()=>null,
    }}>{message.content.replace(internalId,'')}</Markdown></div>
    {message.proposal&&<ProposalCard proposal={message.proposal} state={state} busy={busy} onConfirm={onConfirm} onCancel={onCancel}/>}
    {message.document&&<DocumentCard document={message.document}/>}
    {!!message.sources?.length&&!message.proposal&&<Sources sources={message.sources}/>}
  </article>;
}
