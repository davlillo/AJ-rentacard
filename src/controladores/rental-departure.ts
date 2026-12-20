import type {Reservation} from '../lib/supabase/reservations';
import {timestamp} from './rental-lifecycle';
import {rentalDateTime} from './rental-workflow';

// The server raises one bundled departure error. This controller names the real blocker with the
// same facts the folio already has, so the operator gets a next action instead of a list of
// unrelated causes. The server keeps every guard: this only explains the response before asking.
export type DepartureBlocker='not-confirmed'|'not-prepared'|'before-interval'|'after-interval'|
  'vehicle-unavailable'|'vehicle-not-ready';
export type DepartureAction='confirm'|'wait'|'correct-end'|'review-vehicle'|null;

export interface DepartureVehicle{status:string;readiness_hold?:boolean|null;}
export interface DepartureReadiness{
  ready:boolean;blocker:DepartureBlocker|null;message:string;action:DepartureAction;
}

function blocked(blocker:DepartureBlocker,message:string,action:DepartureAction):DepartureReadiness{
  return{ready:false,blocker,message,action};
}

// Mirrors the guard of `execute_rental_command`/depart: confirmed reservation, pending handover,
// available vehicle, no readiness hold and now inside [starts_at, ends_at). An open-ended rental
// (ends_at infinity) has no upper bound, so it never reports a finished interval.
export function rentalDepartureReadiness(
  booking:Reservation,vehicle:DepartureVehicle,now:number=Date.now(),
):DepartureReadiness{
  if(booking.status!=='Confirmada')
    return blocked('not-confirmed','La reserva todavía no está confirmada. Confírmela antes de entregar el vehículo.','confirm');
  if(booking.rental_state!=='Preparado'){
    const state=booking.rental_state==='Entregado'?'El vehículo ya se entregó en este alquiler.'
      :['Devuelto','Cerrado'].includes(booking.rental_state)?'Este alquiler ya fue devuelto.'
        :'El alquiler no está pendiente de entrega.';
    return blocked('not-prepared',`${state} Actualice el alquiler antes de continuar.`,null);
  }
  if(vehicle.status!=='Disponible')
    return blocked('vehicle-unavailable',
      `El vehículo no está disponible: su estado actual es «${vehicle.status||'desconocido'}». `+
      'Regístrelo como disponible desde el expediente del vehículo antes de entregarlo.','review-vehicle');
  if(vehicle.readiness_hold===true)
    return blocked('vehicle-not-ready',
      'El vehículo está retenido por la revisión de la devolución anterior. '+
      'Libérelo desde el expediente del vehículo antes de entregarlo.','review-vehicle');
  const start=timestamp(booking.starts_at),end=timestamp(booking.ends_at);
  if(Number.isFinite(start)&&now<start)
    return blocked('before-interval',
      `La entrega está planificada para ${rentalDateTime(new Date(start).toISOString())} y todavía no comienza. `+
      'Espere a esa hora para registrar la salida.','wait');
  if(Number.isFinite(end)&&now>=end)
    return blocked('after-interval',
      `El intervalo planificado terminó el ${rentalDateTime(new Date(end).toISOString())} y la entrega quedó fuera de fecha. `+
      'Extienda la fecha final del alquiler antes de entregar el vehículo.','correct-end');
  return{ready:true,blocker:null,message:'',action:null};
}
