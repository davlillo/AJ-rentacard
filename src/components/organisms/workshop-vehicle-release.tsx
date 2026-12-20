'use client';
import {useId,useState} from 'react';
import {Clock3} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {useBusiness} from '@/hooks/use-business';
import {useCaseAction} from '@/hooks/use-case-action';
import {rentalRpc} from '@/lib/supabase/reservations';
import styles from './vehicle-release-review.module.css';

// A vehicle of the business that already left the workshop: somebody checks it and it can be rented again.
// Whoever shows it decides with `releasableFromWorkshop` that there is nothing else pending.
export function WorkshopVehicleRelease({vehicle,onChange}:{vehicle:{id:string;version?:number};onChange:()=>Promise<void>}){
  const {can}=useBusiness();const {busy,error,execute}=useCaseAction(onChange);const [note,setNote]=useState('');const fieldId=useId();
  return <section className={styles.card} data-tone="pending" aria-label="Dejar el vehículo disponible">
    <Clock3 size={18} aria-hidden="true"/>
    <div className={styles.body}><h3 className={styles.title}>Falta dejar el vehículo disponible</h3>
      <p className={styles.observation}>El trabajo ya se entregó. Revise el vehículo para que pueda alquilarse de nuevo.</p>
      {can('orders.write')?<form className={styles.form} onSubmit={event=>{event.preventDefault();
        const payload={vehicleId:vehicle.id,expectedVersion:vehicle.version,note:note.trim()};
        void execute('vehicle.release_workshop',payload,key=>rentalRpc('release_workshop_vehicle',{payload,idempotency_key:key}));}}>
        <label className="form-field" htmlFor={fieldId}><span>¿Cómo quedó el vehículo?</span>
          <textarea id={fieldId} required maxLength={2000} rows={2} value={note} onChange={event=>setNote(event.target.value)}
            placeholder="Ej.: limpio, probado y con todos sus documentos"/></label>
        {error&&<p role="alert" className="form-error">{error}</p>}
        <div className={styles.actions}><Button type="submit" disabled={busy||!note.trim()}>{busy?'Guardando…':'Dejar disponible'}</Button></div>
      </form>:<p className={styles.blocker}>Pida a una persona autorizada que lo deje disponible.</p>}</div>
  </section>;
}
