'use client';
import {useId,useState} from 'react';
import {FileDown,ImageDown} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {quoteScopeAvailability,quoteScopeFileSuffix,type QuoteExportScope,type QuoteScopeInput} from '@/lib/documents/quote-scope';
import type {QuoteVersion} from '@/lib/supabase/estimates';
import styles from './quote-export.module.css';

const scopes:{key:QuoteExportScope;label:string}[]=[
  {key:'full',label:'Completo'},
  {key:'materials',label:'Solo materiales'},
  {key:'labor',label:'Solo mano de obra'},
];

// The client document of one budget version, in one of three scopes. A category scope
// is a projection generated on this device: it is downloaded and never stored, so a
// partial document can never be cached under the full document of the version.
// `fullPdf` lets a caller keep its stored canonical PDF for the full scope only.
export function QuoteExport({quote,baseName,fullPdf}:{
  quote:QuoteVersion&QuoteScopeInput;baseName:string;
  fullPdf?:()=>Promise<string|null>;
}){
  const available=quoteScopeAvailability(quote);
  const [scope,setScope]=useState<QuoteExportScope>('full');
  const [busy,setBusy]=useState<'pdf'|'png'|null>(null);const [error,setError]=useState('');
  const name=useId();
  const selected=available[scope]?scope:'full';
  const fileName=baseName+quoteScopeFileSuffix[selected];
  async function download(kind:'pdf'|'png'){
    setBusy(kind);setError('');
    try{
      const pdf=await import('@/lib/documents/pdf');
      if(kind==='png'){
        const image=await import('@/lib/documents/quote-image');
        await image.downloadQuoteImages(pdf.quoteDocumentContent(quote,selected),fileName);
        return;
      }
      const stored=selected==='full'&&fullPdf?await fullPdf():null;
      const base64=stored??pdf.bytesToBase64(await pdf.createBusinessPdf(pdf.quoteDocumentContent(quote,selected),await pdf.browserFont()));
      pdf.downloadPdf(base64,fileName+'.pdf');
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(null);}
  }
  return <section className={styles.export} aria-labelledby={name+'-title'}>
    <h4 id={name+'-title'} className={styles.title}>Documento para el cliente</h4>
    <div className={styles.row}>
      <fieldset className={styles.scopes} disabled={!!busy}>
        <legend className="sr-only">Alcance del documento</legend>
        {scopes.map(option=><label key={option.key} className={styles.scope} data-disabled={!available[option.key]||undefined}>
          <input type="radio" name={name} value={option.key} checked={selected===option.key} disabled={!available[option.key]}
            onChange={()=>setScope(option.key)}/>
          <span>{option.label}</span>
          {!available[option.key]&&<span className="sr-only"> (sin partidas en esta versión)</span>}
        </label>)}
      </fieldset>
      <div className={styles.actions}>
        <Button variant="outline" disabled={!!busy} onClick={()=>{void download('pdf');}}>
          <FileDown size={15} aria-hidden="true"/>{busy==='pdf'?'Preparando PDF…':'Descargar PDF'}</Button>
        <Button variant="outline" disabled={!!busy} onClick={()=>{void download('png');}}>
          <ImageDown size={15} aria-hidden="true"/>{busy==='png'?'Preparando imagen…':'Descargar PNG'}</Button>
      </div>
    </div>
    <p className={styles.hint}>Solo precios para el cliente; no incluye costos internos ni registra envío o aprobación.</p>
    {error&&<p className="form-error" role="alert">{error}</p>}
  </section>;
}
