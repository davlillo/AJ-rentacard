import type {ReservationHistory,Vehicle,VehicleStatus} from '@/types';

export type FleetStatus=VehicleStatus|'Reservado'|'Por liberar';
interface VehicleJob{vehicleId:string;status:string;}
type VehicleCondition=Pick<Vehicle,'id'|'status'|'readiness_hold'>;

// A budget without reception is not work on the vehicle.
const open=(job:VehicleJob)=>job.status!=='Entregado'&&job.status!=='Presupuesto';

// The database keeps «En taller» after the last job was delivered until somebody checks the vehicle.
export function releasableFromWorkshop(vehicle:VehicleCondition,jobs:readonly VehicleJob[]):boolean{
  const own=jobs.filter(job=>job.vehicleId===vehicle.id);
  return vehicle.status==='En taller'&&!vehicle.readiness_hold&&own.some(job=>job.status==='Entregado')&&!own.some(open);
}

// Reservations are commitments, not a replacement for physical rental/workshop state.
export function fleetStatus(vehicle:Vehicle,reservations:ReservationHistory[],now=Date.now(),jobs:readonly VehicleJob[]=[]):FleetStatus{
  if(vehicle.status==='En taller'&&(vehicle.readiness_hold||releasableFromWorkshop(vehicle,jobs)))return 'Por liberar';
  if(vehicle.status!=='Disponible')return vehicle.status;
  const reserved=reservations.some(booking=>booking.vehicleId===vehicle.id&&booking.status==='Confirmada'&&
    booking.rentalState==='Preparado'&&Number.isFinite(Date.parse(booking.start))&&
    (booking.end==='infinity'||Date.parse(booking.end)>now));
  return reserved?'Reservado':'Disponible';
}
