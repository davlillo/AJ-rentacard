'use client';
import {Check} from 'lucide-react';
import {rentalAccounts,rentalLifecycle,rentalStages,type RentalMoneyEvidence} from '@/controladores/rental-lifecycle';
import {rentalWorkflow} from '@/controladores/rental-workflow';
import {rentalAccountsDecision} from '@/controladores/rental-accounts-state';
import {money} from '@/controladores/finanzas';
import type {Reservation,Commitment} from '@/lib/supabase/reservations';
import styles from './rental-stage-progress.module.css';

export function RentalStageProgress({booking,commitments,evidence,shown,onReturnToCurrent,onSelect}:{
  booking:Reservation;commitments:Commitment[];evidence?:RentalMoneyEvidence|null;shown?:number|null;
  onReturnToCurrent?:()=>void;onSelect?:(index:number)=>void;
}){
  const flow=rentalWorkflow(booking,commitments);const progress=rentalLifecycle(booking,flow,evidence);
  const accounts=rentalAccounts(evidence??null);
  const currentStage=progress.currentIndex===null?null:rentalStages[progress.currentIndex];
  // One status line: the current stage, what is still owed and what the vehicle side is doing. The
  // money part follows the shared accounts decision, so an undefined amount never reads as $0.00, and
  // the vehicle's "finalizado" is not repeated while the accounts are still open.
  const mode=accounts?rentalAccountsDecision({accounts,booking,writable:false,ordersWrite:false}).mode:null;
  const owed=!accounts||mode==='settled'||mode==='free-agreement'?'':
    mode==='undefined-amount'?' Importe por definir.':` Pendiente por cobrar: ${money(accounts.pending)}.`;
  const finished=progress.currentIndex===4&&flow.label==='Alquiler finalizado';
  const vehicle=finished?'Alquiler finalizado y cobrado.':progress.currentIndex===4?'Cuentas al día. Falta dejar el vehículo disponible.':flow.label==='Alquiler finalizado'&&progress.currentIndex!==4?'Vehículo devuelto y liberado.':
    `${flow.label}. ${flow.description}`;
  const done=(stage:{complete:boolean;current:boolean})=>stage.complete||(finished&&stage.current);
  const status=currentStage
    ?`${vehicle}${owed}`.trim()
    :'El alquiler está cancelado; no se completaron las fases pendientes.';
  return <section className={styles.progress} aria-label="Fases del alquiler">
    <ol>{progress.stages.map((stage,index)=><li key={stage.label} className={done(stage)?styles.complete:stage.current?styles.current:''}
      aria-current={stage.current?'step':undefined}>
      <button type="button" onClick={()=>onSelect?.(index)} aria-label={`${stage.label}: ${stage.complete?'completado':stage.current?'fase actual':'pendiente'}`}>
        <span className={styles.circle} aria-hidden="true">{done(stage)?<Check size={17} strokeWidth={3}/>:index+1}</span>
        <strong>{stage.label}</strong>
      </button>{index<progress.stages.length-1&&<span className={styles.rail} aria-hidden="true"/>}
    </li>)}</ol>
    <p className={styles.now} aria-hidden="true">{rentalStages[shown??progress.currentIndex??0]}</p>
    <p className={styles.status} role="status">{status}</p>
    {shown!==undefined&&shown!==null&&progress.currentIndex!==null&&shown!==progress.currentIndex&&
      <p className={styles.caption}>Está consultando la etapa <strong>{rentalStages[shown]}</strong>.
        {onReturnToCurrent&&<> <button type="button" className={`text-link ${styles.back}`} onClick={onReturnToCurrent}>Volver a la etapa actual</button></>}</p>}
  </section>;
}
