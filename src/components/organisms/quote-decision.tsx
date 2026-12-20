'use client';
import {useId,useState} from 'react';
import {CheckCircle2,XCircle,ClipboardCheck} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {clarityLabels} from '@/controladores/budget-clarity';
import styles from './quote-decision.module.css';

export type QuoteDecisionCommand='approve'|'reject';
export interface QuoteDecisionPayload {estimateId:string;approverName:string;evidence:string;}

// The client's decision on a budget version is the gate of the approval stage. It is a
// visible panel with one primary action, never a collapsed form: the operator always sees
// that the stage waits for it and where to record it. The dialog asks for an explicit
// choice (no preselected answer), who authorizes it and the evidence of the agreement.
export function QuoteDecision({estimateId,versionLabel,amountLabel,busy,error,internal=false,onDecide}:{
  estimateId:string;versionLabel:string;amountLabel:string;busy:boolean;error?:string;internal?:boolean;
  onDecide:(command:QuoteDecisionCommand,payload:QuoteDecisionPayload)=>Promise<boolean>;
}){
  const [open,setOpen]=useState(false);
  const [decision,setDecision]=useState<QuoteDecisionCommand|''>('');
  const [approverName,setApproverName]=useState('');const [evidence,setEvidence]=useState('');
  const id=useId();
  function reset(){setDecision('');setApproverName('');setEvidence('');}
  const ready=!!decision&&!!approverName.trim()&&!!evidence.trim();
  return <section className={styles.panel} aria-labelledby={id+'-title'}>
    <div className={styles.copy}>
      <span className={styles.kicker}>{internal?'Presupuesto interno sin aprobar':'Decisión del cliente pendiente'}</span>
      <h3 id={id+'-title'} className={styles.title}>{versionLabel} · {amountLabel}</h3>
      <p className={styles.text}>{internal?'Alguien del negocio debe aprobarlo o rechazarlo antes de entregar el vehículo.':'El trabajo continúa cuando registre si el cliente aprueba o rechaza esta versión.'}</p>
    </div>
    <Button onClick={()=>setOpen(true)} disabled={busy}><ClipboardCheck size={16} aria-hidden="true"/>Registrar decisión</Button>
    <Dialog open={open} onOpenChange={next=>{if(busy)return;setOpen(next);if(!next)reset();}}>
      <DialogContent closeDisabled={busy} aria-describedby={id+'-description'}>
        <DialogTitle className={styles.dialogTitle}>{internal?'Aprobar el gasto interno':'Registrar decisión del cliente'}</DialogTitle>
        <DialogDescription id={id+'-description'} className={styles.dialogText}>{versionLabel} · {amountLabel}</DialogDescription>
        <form className={styles.form} onSubmit={event=>{event.preventDefault();if(!ready||!decision)return;
          void onDecide(decision,{estimateId,approverName:approverName.trim(),evidence:evidence.trim()})
            .then(ok=>{if(ok){setOpen(false);reset();}});}}>
          <fieldset className={styles.choices} disabled={busy}>
            <legend>{internal?'1 · ¿Se autoriza este gasto?':'1 · Qué decidió el cliente'}</legend>
            <label className={styles.choice} data-tone="approve">
              <input type="radio" name="decision" value="approve" checked={decision==='approve'} onChange={()=>setDecision('approve')} required/>
              <CheckCircle2 size={18} aria-hidden="true"/><span>Aprobó el presupuesto</span></label>
            <label className={styles.choice} data-tone="reject">
              <input type="radio" name="decision" value="reject" checked={decision==='reject'} onChange={()=>setDecision('reject')}/>
              <XCircle size={18} aria-hidden="true"/><span>Lo rechazó</span></label>
          </fieldset>
          <fieldset className={styles.record} disabled={busy}>
            <legend>2 · Quién lo autorizó y cómo quedó constancia</legend>
            <label className="form-field"><span>{clarityLabels.approver}</span>
              <input name="approverName" required maxLength={200} value={approverName} onChange={event=>setApproverName(event.target.value)}/></label>
            <label className="form-field"><span>{internal?'Motivo':clarityLabels.evidence}</span>
              <textarea name="evidence" required rows={3} maxLength={4000} value={evidence}
                placeholder={internal?'Anote por qué se autoriza o se rechaza.':'Pegue el mensaje del cliente o anote cómo lo aprobó: WhatsApp, correo, firma en el presupuesto o llamada.'}
                onChange={event=>setEvidence(event.target.value)}/></label>
            {!internal&&<p className={styles.recordNote}>Es lo que respalda el cobro de este total si el cliente lo reclama después.</p>}
          </fieldset>
          {error&&<p className="form-error" role="alert">{error}</p>}
          <div className={styles.actions}>
            <Button type="button" variant="outline" disabled={busy} onClick={()=>{setOpen(false);reset();}}>Volver</Button>
            <Button type="submit" variant={decision==='reject'?'destructive':'default'} disabled={busy||!ready}>
              {busy?'Guardando…':decision==='approve'?'Confirmar aprobación':decision==='reject'?'Confirmar rechazo':'Elija una decisión'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </section>;
}
