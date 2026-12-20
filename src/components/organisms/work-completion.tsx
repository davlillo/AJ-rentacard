'use client';
import {useState} from 'react';
import {CheckCircle2,Wrench} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {useBusiness} from '@/hooks/use-business';
import {useCaseAction} from '@/hooks/use-case-action';
import {completeWorkshopWork} from '@/lib/supabase/workshop';
import type {CaseOrder} from '@/lib/supabase/cases';
import styles from './work-completion.module.css';

// The work stage closes only through the persisted completion command. Open tasks never
// block it; after a successful save the folio reloads and the stage advance moves on.
export function WorkCompletion({job,onChange}:{job:CaseOrder;onChange:()=>Promise<void>}){
  const {can}=useBusiness();const {busy,error,execute}=useCaseAction(onChange);
  const [note,setNote]=useState('');
  const finished=job.status==='Control de calidad'||job.status==='Entregado';
  if(finished)return <section className={`${styles.card} ${styles.done}`} aria-label="Trabajo terminado">
    <CheckCircle2 size={20} aria-hidden="true"/>
    <div><h3 className={styles.title}>Trabajo terminado</h3>
      <p className={styles.text}>{job.status==='Entregado'?'El vehículo ya fue entregado.':job.internal_job?'Listo para entregar.':'Listo para cobrar y entregar.'}</p></div>
  </section>;
  const allowed=can('expenses.write')&&job.version!==undefined;
  return <section className={styles.card} aria-label="Terminar el trabajo">
    <Wrench size={20} aria-hidden="true"/>
    <form className={styles.form} onSubmit={event=>{event.preventDefault();if(!allowed)return;
      const payload={orderId:job.id,expectedVersion:job.version!,...(note.trim()?{note:note.trim()}:{})};
      void execute('workshop.complete_work',payload,key=>completeWorkshopWork(payload,key)).then(ok=>{if(ok)setNote('');});}}>
      <div className={styles.copy}><h3 className={styles.title}>¿Terminó el trabajo en el vehículo?</h3>
        <label className={styles.note}><span className="sr-only">Nota de cierre (opcional)</span>
          <input value={note} onChange={event=>setNote(event.target.value)} maxLength={2000} disabled={busy||!allowed}
            placeholder="Nota de cierre (opcional)"/></label></div>
      <Button type="submit" disabled={busy||!allowed}>{busy?'Guardando…':'Marcar trabajo terminado'}</Button>
    </form>
    {!can('expenses.write')&&<p className={styles.text}>Requiere permiso para registrar el cierre del trabajo.</p>}
    {error&&<p className="form-error" role="alert">{error}</p>}
  </section>;
}
