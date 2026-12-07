'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {CheckCircle2,AlertTriangle,RefreshCw,CarFront} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {Button} from '@/components/ui/button';
import {money} from '@/controladores/finanzas';
import {orderHref} from '@/lib/supabase/cases';
import {deliveryChecklist,deliverOrder,loadDelivery,type DeliveryChecklist,type WorkshopDelivery} from '@/lib/supabase/workshop';
import {deliveryActaMoment,deliveryPendingCost,deliveryPendingEstimate} from '@/controladores/workshop-delivery-labels';
import {Disclosure} from './disclosure';
import styles from './workshop-delivery.module.css';

// The delivery review lists only what actually blocks, each with the stage that resolves
// it. Open tasks are informational. The server re-checks every guard when confirming.
export function WorkshopDeliveryReview({orderId,onChange,quoteLabels}:{orderId:string;onChange?:()=>Promise<void>;quoteLabels?:Record<string,string>}){
  const {refresh}=useBusiness();const [checklist,setChecklist]=useState<DeliveryChecklist|null>(null);
  const [delivery,setDelivery]=useState<WorkshopDelivery>();const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const sending=useRef(false);const attempt=useRef<{body:string;key:string}|null>(null);
  async function reload(){setLoading(true);
    try{const [checklist,delivery]=await Promise.all([deliveryChecklist(orderId),loadDelivery(orderId)]);setChecklist(checklist);setDelivery(delivery);}
    finally{setLoading(false);}}
  useEffect(()=>{void reload().catch(error=>setError(error.message));},[orderId]);
  const href=(section:string)=>orderHref(orderId)+'&seccion='+encodeURIComponent(section);
  const pendingCosts=checklist?.costs.filter(cost=>cost.disposition==='Pendiente')??[];
  const pending=checklist?deliveryPendingEstimate(checklist.pendingEstimate,quoteLabels??{},checklist.unbilledEstimate):null;
  const blockers=checklist?[
    ...(checklist.openTimers.length?[<>Cronómetros abiertos: <strong>{checklist.openTimers.length}</strong> — detener en <Link href={href('Tareas')}>Tareas</Link></>]:[]),
    ...pendingCosts.map(cost=><>{deliveryPendingCost(cost)} — clasificar en <Link href={href('Costos')}>Costos del trabajo</Link></>),
    ...(!pendingCosts.length&&checklist.pendingCosts>0?[<>Costos sin clasificar: <strong>{checklist.pendingCosts}</strong> — clasificar en <Link href={href('Costos')}>Costos del trabajo</Link></>]:[]),
    // The server reports either a draft to decide (a quote id) or an approved amount still to issue (a label).
    ...(pending?.kind==='decision'?[<>Presupuesto pendiente de decisión · {pending.label} — <Link href={href('Aprobación del cliente')}>decidir en Aprobación</Link></>]:[]),
    ...(pending?.kind==='issuance'?[<>{pending.label} — <Link href={href('Cobros')}>emitir en Cobros</Link></>]:[]),
    ...(checklist.estimatedUnpaid>0?[<>Saldo por cobrar: <strong>{money(checklist.estimatedUnpaid)}</strong> — <Link href={href('Cobros')}>revisar Cobros</Link> o autorice crédito abajo</>]:[]),
    ...(checklist.pendingFields.length?[<>Datos de recepción pendientes: {checklist.pendingFields.join(', ')}</>]:[]),
  ]:[];
  const timersOpen=!!checklist?.openTimers.length;
  return <section className={styles.delivery} aria-busy={loading}>
    {checklist&&!delivery&&<div className={styles.review}>
      <div className={styles.reviewHead}>
        <h3 className={styles.title}>{blockers.length?'Antes de entregar':'Listo para entregar'}</h3>
        <Button variant="ghost" size="sm" disabled={busy||loading} onClick={()=>{void reload().catch(error=>setError(error.message));}}>
          <RefreshCw size={14} aria-hidden="true" className={loading?'animate-spin':undefined}/>Revisar de nuevo</Button>
      </div>
      {blockers.length?<ul className={styles.blockers} aria-label="Pendientes de entrega">
        {blockers.map((blocker,index)=><li key={index}><AlertTriangle size={16} aria-hidden="true"/><span>{blocker}</span></li>)}
      </ul>:<p className={styles.ready}><CheckCircle2 size={18} aria-hidden="true"/>Sin costos por clasificar, cronómetros abiertos ni versiones por decidir.</p>}
      {checklist.openTasks.length>0&&<div className={styles.tasks} aria-label="Tareas abiertas de este trabajo">
        <span>{checklist.openTasks.length} {checklist.openTasks.length===1?'tarea abierta':'tareas abiertas'} · no impiden entregar:</span>
        <ul>{checklist.openTasks.map(task=><li key={task.id}>{task.description} — <Link href={href('Tareas')}>revisar en Tareas</Link></li>)}</ul>
      </div>}
    </div>}
    {loading&&!checklist&&<p role="status" className={styles.loading}>Revisando la entrega…</p>}
    {checklist&&(delivery?<section className={styles.acta} aria-label="Acta de entrega">
      <CheckCircle2 size={20} aria-hidden="true"/>
      <div><h3 className={styles.title}>Vehículo entregado</h3>
        <p>{delivery.exception?'Entrega por excepción':'Entrega ordinaria'} · Recibió {delivery.recipient} · {deliveryActaMoment(delivery.created_at)}</p>
        {delivery.evidence&&<p className={styles.muted}>{delivery.evidence}</p>}
        {delivery.reason&&<p className={styles.muted}>{delivery.reason}</p>}</div></section>:
      <form className={styles.form} onSubmit={event=>{
        event.preventDefault();if(sending.current)return;const fields=new FormData(event.currentTarget);
        const payload={orderId,expectedVersion:checklist.version,recipient:String(fields.get('recipient')),evidence:String(fields.get('evidence')),
          exception:fields.get('exception')==='on',reason:String(fields.get('reason')??''),creditReason:String(fields.get('creditReason')??''),
          acknowledgePendingReception:fields.get('acknowledgePendingReception')==='on'};
        const body=JSON.stringify(payload);if(attempt.current?.body!==body)attempt.current={body,key:crypto.randomUUID()};
        sending.current=true;setBusy(true);setError('');
        void deliverOrder(payload,attempt.current.key).then(async delivery=>{setDelivery(delivery);await refresh();await reload();await onChange?.();})
          .catch(error=>setError(error.message)).finally(()=>{sending.current=false;setBusy(false);});
      }}>
        <div className={styles.fields}>
          <label className="form-field"><span>Persona que recibe</span><input name="recipient" required autoComplete="name"/></label>
          <label className="form-field"><span>Observaciones de entrega</span><textarea name="evidence" required rows={2} placeholder="Estado en que se entrega, documentos, llaves…"/></label>
        </div>
        {checklist.estimatedUnpaid>0&&<label className="form-field"><span>Autorización de crédito y motivo</span><textarea name="creditReason" rows={2}/></label>}
        {!!checklist.pendingFields.length&&<label className={styles.check}><input type="checkbox" name="acknowledgePendingReception" required/>
          Revisé los datos de recepción pendientes; quedan anotados en el acta.</label>}
        <Disclosure label="Entrega por excepción" hint="Solo gerencia">
          <div className={styles.exception}>
            <label className={styles.check}><input type="checkbox" name="exception"/> Solicitar entrega por excepción</label>
            <label className="form-field"><span>Motivo de excepción</span><textarea name="reason" rows={2}/></label>
            {checklist.estimatedUnpaid<=0&&<label className="form-field"><span>Autorización de crédito y motivo</span><textarea name="creditReason" rows={2}/></label>}
          </div>
        </Disclosure>
        <div className={styles.submit}>
          <Button type="submit" disabled={busy||timersOpen}><CarFront size={16} aria-hidden="true"/>{busy?'Entregando…':'Entregar vehículo'}</Button>
          {timersOpen&&<span className={styles.muted}>Detenga los cronómetros abiertos para entregar.</span>}
        </div>
      </form>)}
    {error&&<p role="alert" className="form-error mt-4">{error}</p>}
  </section>;
}
