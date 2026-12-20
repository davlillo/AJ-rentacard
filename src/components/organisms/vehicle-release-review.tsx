'use client';
import Link from 'next/link';
import {useId,useState} from 'react';
import {CheckCircle2,Clock3,TriangleAlert} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {useBusiness} from '@/hooks/use-business';
import {useCaseAction} from '@/hooks/use-case-action';
import {rentalRpc,type Reservation,type Commitment} from '@/lib/supabase/reservations';
import type {CaseFile} from '@/lib/supabase/cases';
import {vehicleHref} from '@/lib/supabase/cases';
import {folio} from '@/controladores/folios';
import {rentalDateTime,rentalCleaningStatus,rentalCleaningReviewable} from '@/controladores/rental-workflow';
import styles from './vehicle-release-review.module.css';

// The release puts a returned vehicle back in service. "Entrega" is the handover to the client
// and "Devolución" the return; the release is the third, separate event. The command, the
// payload, the optimistic versions, the idempotency key and the permission check are exactly
// the canonical ones: only the presentation changed.
interface ReleaseResult {
  reservation:Reservation;vehicle:{status:string;version:number;readiness_hold:boolean};cleaning:Commitment;
  cleaningReviewed:boolean;releaseBlocked:boolean;
}
interface ReleaseConfirmation {
  command:'review_return_cleaning';payload:Record<string,unknown>;folio:string;customer:string;vehicle:string;
}
const releasedNotice='Vehículo liberado. El servidor confirmó la liberación del vehículo.';
const heldNotice='Liberación registrada. El vehículo sigue retenido por otros compromisos o trabajos.';

export function VehicleReleaseReview({file,booking,onChange}:{file:CaseFile;booking:Reservation;onChange:()=>Promise<void>}){
  const {can}=useBusiness();const {busy,error,execute}=useCaseAction(onChange);
  const [confirmation,setConfirmation]=useState<ReleaseConfirmation|null>(null);const [notice,setNotice]=useState('');
  const [reason,setReason]=useState('');const fieldId=useId();
  const {cleaning,returned,reviewed,conflict}=rentalCleaningStatus(booking,file.commitments);
  const reviewable=cleaning.find(block=>rentalCleaningReviewable(booking,block));
  const conflictBlock=cleaning.find(block=>/^CONFLICTO/i.test(block.reason??''));
  // The block the release closed: the most recent inactive one after the return, with its observation.
  const returnedAt=Date.parse(booking.actual_return_at??'');
  const released=[...cleaning].filter(block=>!block.active&&Boolean(block.reason?.trim())&&!/^CONFLICTO/i.test(block.reason)&&
    (!Number.isFinite(returnedAt)||Date.parse(block.ends_at)>=returnedAt))
    .sort((a,b)=>Date.parse(b.ends_at)-Date.parse(a.ends_at))[0];
  async function confirm(){
    if(!confirmation)return;
    const intent=confirmation;
    const saved=await execute('reservation.'+intent.command,intent.payload,async key=>{
      const result=await rentalRpc<ReleaseResult>('execute_reservation_command',{
        command:intent.command,payload:intent.payload,idempotency_key:key});
      if(result.cleaningReviewed){
        setNotice(result.releaseBlocked?heldNotice:releasedNotice);
        setConfirmation(null);setReason('');
      }
      return result;
    });
    if(saved)setConfirmation(null);
  }
  const commitments=<Link className="text-link" href="/alquileres/?vista=bloqueos">Ver compromisos de la flota →</Link>;

  // One state at a time: released, blocked, pending, or not yet returned.
  if(reviewed||notice){
    const held=notice===heldNotice;
    return <section className={styles.card} data-tone={held?'warn':'ok'} aria-label="Liberación del vehículo">
      {held?<TriangleAlert size={20} aria-hidden/>:<CheckCircle2 size={20} aria-hidden/>}
      <div className={styles.body}>
        <h3 className={styles.title}>{held?'Liberación registrada · vehículo retenido':'Vehículo liberado'}</h3>
        <p className={styles.meta}>{released?rentalDateTime(released.ends_at):notice?'Ahora':'Registrada'}
          {file.vehicle.status!=='Disponible'&&<> · Estado actual: {file.vehicle.status}</>}</p>
        {released&&<p className={styles.observation}>{released.reason}</p>}
        {notice&&<p className="sr-only" role="status">{notice}</p>}
        <p className={styles.links}>{held?commitments:<Link className="text-link" href={vehicleHref(file.vehicle.id)}>Ver vehículo →</Link>}</p>
      </div>
    </section>;
  }
  if(!returned)return <p className={styles.waiting}><Clock3 size={16} aria-hidden/>La liberación se habilita al registrar la devolución.</p>;
  const canRelease=Boolean(reviewable)&&can('orders.write');
  const upcoming=cleaning.find(block=>block.active&&Date.parse(block.starts_at)>=Date.now());
  return <section className={styles.card} data-tone={conflict?'error':'pending'} aria-label="Liberación del vehículo">
    {conflict?<TriangleAlert size={20} aria-hidden/>:<Clock3 size={20} aria-hidden/>}
    <div className={styles.body}>
      <h3 className={styles.title}>Falta dejar el vehículo disponible</h3>
      <p className={styles.meta}>Devuelto {booking.actual_return_at?rentalDateTime(booking.actual_return_at):''} · Vehículo {file.vehicle.status.toLowerCase()}</p>
      {conflict&&<p className={styles.blocker} role="alert">{conflictBlock?.reason??'Compromiso en conflicto'}
        {conflictBlock&&<> · {rentalDateTime(conflictBlock.starts_at)} – {rentalDateTime(conflictBlock.ends_at)}</>}</p>}
      {!reviewable&&<p className={styles.blocker}>{upcoming?`Se puede liberar desde ${rentalDateTime(upcoming.starts_at)}`:
        cleaning.length?'No hay un compromiso de esta devolución listo para liberar. Actualice el alquiler.':
        'No se encontró el compromiso de esta devolución. Revise los compromisos de la flota.'}</p>}
      {canRelease&&reviewable&&<form className={styles.form} onSubmit={event=>{
        event.preventDefault();const f=new FormData(event.currentTarget);const block=reviewable;
        setConfirmation(Object.freeze({command:'review_return_cleaning',payload:Object.freeze({
          reservationId:booking.id,blockId:block.id,expectedVersion:booking.version,expectedVehicleVersion:file.vehicle.version,
          reason:String(f.get('reason')).trim(),
        }),folio:folio('ALQ',booking.folio_number),customer:booking.customer_snapshot.name,vehicle:file.vehicle.plate}));
      }}><label className="form-field" htmlFor={fieldId}><span>Condición del vehículo al liberarlo</span>
        <textarea id={fieldId} name="reason" required maxLength={4000} rows={2} disabled={busy}
          placeholder="Ej.: limpio, sin daños nuevos, tanque lleno."
          value={reason} onChange={event=>{setReason(event.target.value);event.target.setCustomValidity(
            event.target.value.trim()?'':'Describa la condición del vehículo.');}}/></label>
        <div className={styles.actions}>
          <Button type="submit" disabled={busy||!reason.trim()||!Number.isInteger(file.vehicle.version)}>Liberar vehículo</Button>
          {(conflict||!reviewable)&&commitments}
        </div>
      </form>}
      {(!canRelease||!reviewable)&&<p className={styles.links}>{commitments}</p>}
      {!confirmation&&error&&<p className="form-error" role="alert">{error}</p>}
    </div>
    <Dialog open={Boolean(confirmation)} onOpenChange={open=>{if(!open&&!busy)setConfirmation(null);}}>
      <DialogContent closeDisabled={busy}>
        <DialogTitle className={styles.dialogTitle}>¿Liberar el vehículo?</DialogTitle>
        <DialogDescription className={styles.dialogText}>
          {confirmation?`${confirmation.folio} · ${confirmation.customer} · ${confirmation.vehicle}`:''}
        </DialogDescription>
        {confirmation&&<div className={styles.dialogBody}>
          <blockquote>{String(confirmation.payload.reason)}</blockquote>
          <p>Vuelve a estar disponible si no tiene otros compromisos. Liberarlo no cobra nada ni cancela deuda.</p>
          {(booking.version!==confirmation.payload.expectedVersion||file.vehicle.version!==confirmation.payload.expectedVehicleVersion)&&
            <p className="inline-note" role="status">El alquiler o el vehículo cambió desde que abrió esta confirmación. Revise antes de reintentar.</p>}
          {error&&<p className="form-error" role="alert">{error}</p>}
          <div className={styles.dialogActions}>
            <Button type="button" variant="outline" disabled={busy} onClick={()=>setConfirmation(null)}>Volver</Button>
            <Button type="button" disabled={busy||!can('orders.write')} onClick={()=>void confirm()}>{busy?'Liberando…':'Confirmar liberación'}</Button>
          </div>
        </div>}
      </DialogContent>
    </Dialog>
  </section>;
}
