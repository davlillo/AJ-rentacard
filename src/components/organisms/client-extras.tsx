'use client';
import {useId,useState} from 'react';
import {Plus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/atoms/badge';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {useBusiness} from '@/hooks/use-business';
import {useCaseAction} from '@/hooks/use-case-action';
import {money} from '@/controladores/finanzas';
import {clientExtraAvailableKinds,clientExtraQuotePayload,clientExtraStateLabels,isParentVersionConflict,parentConflictRecovery,workshopClientExtras,
  type ClientExtraKind,type ClientExtraState,type WorkshopClientExtra} from '@/controladores/workshop-extras';
import {caseCommand,type CaseFile,type CaseOrder} from '@/lib/supabase/cases';
import styles from './client-extras.module.css';

const kindLabel:Record<ClientExtraKind,string>={Material:'Material',Trabajo:'Mano de obra',Tercero:'Servicio externo',Indirecto:'Otro costo'};
const tone:Record<ClientExtraState,string>={'sin-precio':'amber','pendiente-aprobacion':'amber',rechazado:'red',aprobado:'blue',emitido:'green'};

// Authorized additional costs of the job and what the client pays for them. The internal
// cost and the client price are separate columns: the price is always typed by the
// operator and never copied from the supplier cost. Adding the extra saves a new full
// budget revision that waits for the client decision; nothing is approved or issued here.
export function ClientExtras({file,job,onChange,onDecide,onIssue}:{
  file:CaseFile;job:CaseOrder;onChange:()=>Promise<void>;onDecide:()=>void;onIssue?:()=>void;
}){
  const {can}=useBusiness();
  const extras=workshopClientExtras(file,job.id);
  const [pricing,setPricing]=useState<WorkshopClientExtra|null>(null);
  if(!extras.length)return null;
  const writable=can('expenses.write')&&job.status!=='Entregado';
  // A column nobody can act on is noise: the actions column exists only when at least one
  // row offers a real button. The same test decides the header and every cell.
  const actionable=(extra:WorkshopClientExtra)=>
    (writable&&(extra.state==='sin-precio'||extra.state==='rechazado'))
    ||extra.state==='pendiente-aprobacion'
    ||(extra.state==='aprobado'&&!!onIssue);
  const showActions=extras.some(actionable);
  return <section className={styles.extras} aria-labelledby="client-extras-title">
    <h4 id="client-extras-title" className={styles.title}>Adicionales al cliente</h4>
    <div className="table-scroll"><table className={styles.table}>
      <thead><tr><th>Concepto</th><th className={styles.num}>Costo interno</th><th className={styles.num}>Precio al cliente</th><th>Estado</th>
        {showActions&&<th><span className="sr-only">Acciones</span></th>}</tr></thead>
      <tbody>{extras.map(extra=><tr key={extra.costId}>
        <td data-label="Concepto"><strong>{extra.description}</strong>{extra.revision!==null&&<small>Presupuesto v{extra.revision}</small>}</td>
        <td data-label="Costo interno" className={styles.num}>{money(extra.internalCost)}</td>
        <td data-label="Precio al cliente" className={styles.num}>{extra.clientPrice===null?<span className={styles.muted}>Sin precio</span>:money(extra.clientPrice)}</td>
        <td data-label="Estado"><Badge tone={tone[extra.state]}>{clientExtraStateLabels[extra.state]}</Badge><small>{extra.hint}</small></td>
        {showActions&&<td className={styles.actions}>
          {writable&&(extra.state==='sin-precio'||extra.state==='rechazado')&&
            <Button size="sm" variant="outline" onClick={()=>setPricing(extra)}><Plus size={14} aria-hidden="true"/>Agregar extra al cliente</Button>}
          {extra.state==='pendiente-aprobacion'&&<Button size="sm" variant="outline" onClick={onDecide}>Registrar decisión</Button>}
          {extra.state==='aprobado'&&onIssue&&<Button size="sm" variant="outline" onClick={onIssue}>Emitir importe</Button>}
        </td>}
      </tr>)}</tbody>
    </table></div>
    {pricing&&<ExtraPriceDialog extra={pricing} file={file} job={job} onChange={onChange} onClose={()=>setPricing(null)}/>}
  </section>;
}

function ExtraPriceDialog({extra,file,job,onChange,onClose}:{
  extra:WorkshopClientExtra;file:CaseFile;job:CaseOrder;onChange:()=>Promise<void>;onClose:()=>void;
}){
  const {busy,error,execute}=useCaseAction(onChange);
  const [price,setPrice]=useState('');const [kind,setKind]=useState<ClientExtraKind>('Material');
  const [reason,setReason]=useState('');const [validation,setValidation]=useState('');
  const [refreshed,setRefreshed]=useState(false);const [needsRefresh,setNeedsRefresh]=useState(false);
  const [refreshing,setRefreshing]=useState(false);const [notice,setNotice]=useState('');
  async function refreshQuote(){
    setRefreshing(true);setNeedsRefresh(true);
    try{await onChange();setNeedsRefresh(false);setNotice('Se actualizó el pliego. Revisá el precio y volvé a agregar.');}
    catch{setNotice('No se pudo actualizar el pliego. Intentá actualizarlo nuevamente.');}
    finally{setRefreshing(false);}
  }
  const id=useId();
  const unit=Number(price);
  const total=Number.isFinite(unit)&&price!==''?unit*extra.quantity:null;
  return <Dialog open onOpenChange={next=>{if(!next&&!busy&&!refreshing)onClose();}}>
    <DialogContent closeDisabled={busy||refreshing} aria-describedby={id+'-description'}>
      <DialogTitle className={styles.dialogTitle}>Agregar extra al cliente</DialogTitle>
      <DialogDescription id={id+'-description'} className={styles.dialogText}>
        {extra.description} · costo interno {money(extra.internalCost)}. El precio al cliente lo define usted.
      </DialogDescription>
      <form className={styles.form} onSubmit={event=>{event.preventDefault();
        if(busy||refreshing||needsRefresh)return;
        let payload:Record<string,unknown>;
        try{payload=clientExtraQuotePayload(file,job.id,{costId:extra.costId,clientUnitPrice:price,kind,...(reason.trim()?{reason:reason.trim()}:{})});}
        catch(cause){setValidation((cause as Error).message);return;}
        setValidation('');
        let failure='';
        void execute('quote',payload,async key=>{
          try{return await caseCommand('quote',payload,key);}
          catch(cause){failure=(cause as Error).message;throw cause;}
        }).then(async ok=>{
          if(ok){onClose();return;}
          const recovery=parentConflictRecovery(failure,refreshed);
          if(recovery==='none')return;
          setNeedsRefresh(true);
          if(recovery==='automatic'){setRefreshed(true);await refreshQuote();}
          else setNotice('El pliego volvió a cambiar. Actualizalo antes de agregar el extra.');
        });
      }}>
        <div className={styles.fields}>
          <label className="form-field"><span>Precio unitario al cliente *</span>
            <input type="number" inputMode="decimal" step="0.01" min="0.01" required autoFocus disabled={busy}
              value={price} onChange={event=>setPrice(event.target.value)} placeholder="0.00"/></label>
          <label className="form-field"><span>Tipo de partida</span>
            <select value={kind} disabled={busy} onChange={event=>setKind(event.target.value as ClientExtraKind)}>
              {clientExtraAvailableKinds.map(option=><option key={option} value={option}>{kindLabel[option]}</option>)}</select></label>
        </div>
        <p className={styles.preview} aria-live="polite">{extra.quantity!==1?`${extra.quantity} × `:''}Precio al cliente:{' '}
          <strong>{total===null?'por definir':money(total)}</strong></p>
        <label className="form-field"><span>Motivo (opcional)</span>
          <input value={reason} maxLength={500} disabled={busy} onChange={event=>setReason(event.target.value)} placeholder="Ej. pieza adicional encontrada en el diagnóstico"/></label>
        <p className={styles.dialogText}>Se guarda una nueva versión del presupuesto que espera la decisión del cliente. No aprueba ni emite cobros.</p>
        {notice&&<p className="inline-note" role="status">{notice}</p>}
        {(validation||(error&&!isParentVersionConflict(error)))&&<p className="form-error" role="alert">{validation||error}</p>}
        <div className={styles.dialogActions}>
          <Button type="button" variant="outline" disabled={busy||refreshing} onClick={onClose}>Cancelar</Button>
          {needsRefresh&&<Button type="button" variant="outline" disabled={busy||refreshing} onClick={()=>void refreshQuote()}>{refreshing?'Actualizando…':'Actualizar pliego'}</Button>}
          <Button type="submit" disabled={busy||refreshing||needsRefresh||!price}>{busy?'Guardando…':'Agregar al presupuesto'}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
