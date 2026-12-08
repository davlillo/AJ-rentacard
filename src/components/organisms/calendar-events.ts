// One vocabulary for everything the calendar shows. The screen used to describe a reservation in
// one component, a workshop block in another and a loan in a third, so the same fact looked like
// three different things. Every calendar surface now reads its label, its short code and its
// colour family from here, and nothing is distinguished by colour alone.
import type {Commitment,Reservation} from '@/lib/supabase/reservations';
import type {Vehicle} from '@/types';

export type CalendarFamily='rented'|'reserved'|'workshop'|'cleaning'|'internal'|'loan';
export type CalendarScope='Todo'|'Alquileres'|'Agenda';
export interface CalendarEntry {
  id:string;kind:string;code:string;family:CalendarFamily;vehicleId:string;plate:string;vehicle:string;
  title:string;start:string;end:string;reservationId?:string;block?:Commitment;
}
export interface CalendarKind {kind:string;code:string;family:CalendarFamily;label:string;meaning:string;}

// The short code is what makes an event readable without colour: it is printed inside the event,
// repeated in the legend and read out by the accessible name.
export const CALENDAR_KINDS:CalendarKind[]=[
  {kind:'Alquilado',code:'ALQ',family:'rented',label:'Alquilado',meaning:'El cliente tiene el vehículo'},
  {kind:'Reservado',code:'RES',family:'reserved',label:'Reservado',meaning:'Confirmado, aún no entregado'},
  {kind:'Taller',code:'TAL',family:'workshop',label:'Taller',meaning:'Compromiso de taller'},
  {kind:'Limpieza',code:'LIM',family:'cleaning',label:'Limpieza',meaning:'Preparación posterior'},
  {kind:'Uso interno',code:'USO',family:'internal',label:'Uso interno',meaning:'La empresa usa el vehículo'},
  {kind:'Préstamo',code:'PRE',family:'loan',label:'Préstamo',meaning:'Cedido sin alquiler'},
];
const BY_KIND=new Map(CALENDAR_KINDS.map(entry=>[entry.kind,entry]));
export const AGENDA_KINDS=CALENDAR_KINDS.filter(entry=>!['rented','reserved'].includes(entry.family));
export function calendarKind(kind:string):CalendarKind{
  return BY_KIND.get(kind)??{kind,code:'AGE',family:'internal',label:kind,meaning:'Compromiso de agenda'};
}
export const SCOPES:{value:CalendarScope;label:string}[]=[
  {value:'Todo',label:'Todo el calendario'},{value:'Alquileres',label:'Solo reservas y alquileres'},
  {value:'Agenda',label:'Solo agenda y bloqueos'}];
export function scopeAllows(scope:CalendarScope,family:CalendarFamily):boolean{
  if(scope==='Alquileres')return family==='rented'||family==='reserved';
  if(scope==='Agenda')return family!=='rented'&&family!=='reserved';
  return true;
}
// The same selection the monthly grid has always made: a confirmed reservation that is prepared or
// handed over, and an active commitment that is not the reservation's own hold. Keeping it in one
// place is what lets the agenda list and the grid agree on what exists.
export function calendarEntries(vehicles:Vehicle[],reservations:Reservation[],commitments:Commitment[]):CalendarEntry[]{
  const fleet=new Map(vehicles.map(vehicle=>[vehicle.id,vehicle]));
  const describe=(vehicle:Vehicle|undefined)=>vehicle?`${vehicle.brand} ${vehicle.model}`.trim():'Vehículo sin ficha';
  const entries:CalendarEntry[]=[];
  for(const booking of reservations){
    const vehicle=fleet.get(booking.vehicle_id);
    if(!vehicle||booking.status!=='Confirmada'||!['Preparado','Entregado'].includes(booking.rental_state))continue;
    const kind=calendarKind(booking.rental_state==='Entregado'?'Alquilado':'Reservado');
    entries.push({id:booking.id,kind:kind.kind,code:kind.code,family:kind.family,vehicleId:booking.vehicle_id,
      plate:vehicle.plate||'Sin placa',vehicle:describe(vehicle),title:booking.customer_snapshot.name,
      start:booking.starts_at,end:booking.ends_at,reservationId:booking.id});
  }
  for(const block of commitments){
    const vehicle=fleet.get(block.vehicle_id);
    if(!vehicle||!block.active||block.kind==='Reserva')continue;
    const kind=calendarKind(block.kind);
    entries.push({id:block.id,kind:kind.kind,code:kind.code,family:kind.family,vehicleId:block.vehicle_id,
      plate:vehicle.plate||'Sin placa',vehicle:describe(vehicle),title:block.reason||kind.meaning,
      start:block.starts_at,end:block.ends_at,block});
  }
  return entries.sort((a,b)=>a.start.localeCompare(b.start)||a.plate.localeCompare(b.plate));
}
export function calendarTotals(entries:CalendarEntry[]):{rented:number;reserved:number;agenda:number}{
  return{rented:entries.filter(entry=>entry.family==='rented').length,
    reserved:entries.filter(entry=>entry.family==='reserved').length,
    agenda:entries.filter(entry=>scopeAllows('Agenda',entry.family)).length};
}
