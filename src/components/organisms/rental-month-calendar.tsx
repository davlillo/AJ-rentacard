'use client';
import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {ChevronLeft,ChevronRight,CalendarDays,CalendarPlus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/atoms/badge';
import {VehicleImage} from './vehicle-image';
import {Pagination,usePagination} from './pagination';
import {monthDays,shiftMonth,intersectsDay,calendarDate} from '@/controladores/month-calendar';
import {shiftTimelineDay} from '@/controladores/rental-timeline';
import {calendarEntries,scopeAllows,type CalendarEntry,type CalendarScope} from './calendar-events';
import type {Vehicle} from '@/types';
import type {Reservation,Commitment} from '@/lib/supabase/reservations';
import {rentalDateTime,rentalWorkflow} from '@/controladores/rental-workflow';
import styles from './rental-month-calendar.module.css';

const longDay=(day:string)=>new Date(day+'T12:00:00Z').toLocaleDateString('es-SV',
  {weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const weekdayIndex=(day:string)=>(new Date(day+'T12:00:00Z').getUTCDay()+6)%7;
const entryPeriod=(entry:CalendarEntry)=>entry.end==='infinity'
  ?`Desde ${rentalDateTime(entry.start)} · sin fecha final`
  :`${rentalDateTime(entry.start)} → ${rentalDateTime(entry.end)}`;
// Reservations and agenda commitments reach the grid through the same shape, so a workshop block is
// as readable as a rental instead of being an unnamed coloured strip.
const eventClass=(entry:CalendarEntry)=>entry.family==='reserved'?'calendar-event-reserved'
  :entry.family==='rented'?'calendar-event-rented':'calendar-event-blocked';

export function RentalMonthCalendar({vehicles,reservations,commitments,onOpen,onBlock,month:controlledMonth,
  onMonthChange,onFocusDate,scope='Todo',onSchedule,canSchedule}:{
  vehicles:Vehicle[];reservations:Reservation[];commitments:Commitment[];onOpen:(id:string)=>void;onBlock:(block:Commitment)=>void;
  month?:string;onMonthChange?:(month:string)=>void;onFocusDate?:(day:string)=>void;
  scope?:CalendarScope;onSchedule?:()=>void;canSchedule?:boolean;
}){
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/El_Salvador'});
  const [localMonth,setLocalMonth]=useState(today.slice(0,7));const [selected,setSelected]=useState('');
  const [expandedDay,setExpandedDay]=useState('');const [pinned,setPinned]=useState('');
  const grid=useRef<HTMLDivElement>(null);const moving=useRef(false);
  const month=controlledMonth??localMonth;
  function setMonth(value:string){setLocalMonth(value);onMonthChange?.(value);}
  const days=monthDays(month);const fleetIds=new Set(vehicles.map(v=>v.id));
  const bookings=reservations.filter(r=>fleetIds.has(r.vehicle_id)&&r.status!=='Cancelada').sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
  const page=usePagination(bookings,vehicles.map(v=>v.id).join(','),8);
  const selection=bookings.find(r=>r.id===selected);
  const events=calendarEntries(vehicles,reservations,commitments).filter(entry=>scopeAllows(scope,entry.family));
  // The grid is a picker: one day always holds the keyboard focus and its full detail is listed
  // beside it, which is what makes the same screen readable on a phone.
  const focusDay=pinned.slice(0,7)===month?pinned:month===today.slice(0,7)?today:month+'-01';
  const dayEntries=events.filter(entry=>intersectsDay(focusDay,entry.start,entry.end));
  // The heading counts what this month actually holds, not every event ever read.
  const monthEvents=events.filter(entry=>days.some(day=>day.slice(0,7)===month&&intersectsDay(day,entry.start,entry.end)));
  const period=(start:string,end:string)=>`Entrega: ${rentalDateTime(start)} · Devolución: ${rentalDateTime(end)}`;
  function select(id:string,focusStart=true){const booking=bookings.find(r=>r.id===id);if(!booking)return;
    setSelected(id);if(focusStart){const day=calendarDate(booking.starts_at);setMonth(day.slice(0,7));setPinned(day);onFocusDate?.(day);}}
  function focusOn(target:string){moving.current=true;setPinned(target);
    if(target.slice(0,7)!==month)setMonth(target.slice(0,7));
    onFocusDate?.(target);}
  function onGridKey(event:KeyboardEvent<HTMLDivElement>){
    // Only the day cell drives the arrows. While an event inside a cell has the focus, the arrows
    // belong to it and must not pull the focus away.
    if(!(event.target as HTMLElement).hasAttribute('data-day-focus'))return;
    const steps:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    if(event.key==='PageUp'||event.key==='PageDown'){event.preventDefault();
      return focusOn(shiftMonth(month,event.key==='PageUp'?-1:1)+'-01');}
    if(event.key==='Home'||event.key==='End'){event.preventDefault();
      return focusOn(shiftTimelineDay(focusDay,event.key==='Home'?-weekdayIndex(focusDay):6-weekdayIndex(focusDay)));}
    const step=steps[event.key];if(step===undefined)return;
    event.preventDefault();focusOn(shiftTimelineDay(focusDay,step));}
  // The focus follows the day only after the month that holds it has been painted, so the browser
  // never tries to focus a cell that the month change has just replaced.
  useEffect(()=>{if(!moving.current)return;moving.current=false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${focusDay}"] [data-day-focus]`)?.focus();},[focusDay]);
  function openEntry(entry:CalendarEntry){if(entry.reservationId)select(entry.reservationId,false);else if(entry.block)onBlock(entry.block);}
  return <div className={styles.layout}><section className="panel month-calendar" aria-label="Calendario mensual de vehículos">
    <header><div><span className="section-kicker">DISPONIBILIDAD DE LA FLOTA</span><h2>{new Date(month+'-01T12:00:00Z').toLocaleDateString('es-SV',{month:'long',year:'numeric',timeZone:'America/El_Salvador'})}</h2>
      <p className={styles.monthSummary}>{monthEvents.length} {monthEvents.length===1?'evento':'eventos'} · {vehicles.length} {vehicles.length===1?'vehículo':'vehículos'}</p></div>
      <div className="month-calendar-controls"><button aria-label="Mes anterior" onClick={()=>setMonth(shiftMonth(month,-1))}><ChevronLeft size={18}/></button>
        <button onClick={()=>{setMonth(today.slice(0,7));setPinned(today);onFocusDate?.(today);}}>Hoy</button><button aria-label="Mes siguiente" onClick={()=>setMonth(shiftMonth(month,1))}><ChevronRight size={18}/></button></div></header>
    <div className="calendar-weekdays" aria-hidden="true">{['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><span key={d}>{d}</span>)}</div>
    <div className="calendar-month-grid" role="grid" aria-label={month} ref={grid} onKeyDown={onGridKey}>{days.map(day=>{
      const entries=events.filter(e=>intersectsDay(day,e.start,e.end));
      const inRange=selection&&intersectsDay(day,selection.starts_at,selection.ends_at);
      return <div role="gridcell" key={day} data-date={day} aria-selected={!!inRange} data-focused={day===focusDay}
        aria-label={`${longDay(day)} · ${entries.length?`${entries.length} ${entries.length===1?'evento':'eventos'}: ${entries.map(e=>`${e.kind} ${e.plate}`).join(', ')}`:'sin reservas ni bloqueos'}`}
        className={`calendar-day ${styles.cell} ${day.slice(0,7)!==month?'calendar-day-outside ':''}${inRange?'calendar-day-selected ':''}${day===today?'calendar-day-today':''}`}>
        <button type="button" data-day-focus className={`calendar-day-number ${styles.dayNumber}`} tabIndex={day===focusDay?0:-1}
          aria-label={`Ver la agenda del ${longDay(day)}`} aria-pressed={day===focusDay} onClick={()=>focusOn(day)}>{Number(day.slice(8))}</button>
        <div className="calendar-day-events">{(expandedDay===day?entries:entries.slice(0,2)).map(e=>
          <button key={e.id} className={`calendar-event ${eventClass(e)}`} data-family={e.family}
            aria-label={`${e.plate} · ${e.kind} · ${e.title} · ${day}`} title={`${e.plate} · ${e.kind} · ${e.title}`}
            onClick={()=>openEntry(e)}><strong><em className={styles.code} aria-hidden="true">{e.code}</em>{e.plate}</strong><span>{e.title}</span></button>)}
          {entries.length>2&&<button className="calendar-more" aria-label={`Ver ${expandedDay===day?'menos':'todos los'} eventos del ${day}`}
          aria-expanded={expandedDay===day} onClick={()=>setExpandedDay(expandedDay===day?'':day)}>{expandedDay===day?'Ver menos':`+${entries.length-2} más`}</button>}</div>
      </div>;
    })}</div>
  </section><aside className={`panel calendar-reservations ${styles.reservations}`} aria-label="Reservas por vehículo"><header><CalendarDays size={19}/><div><h2>Reservas y alquileres</h2></div></header>
    <section className={styles.dayAgenda} aria-label={`Agenda del ${longDay(focusDay)}`}>
      <h3>{longDay(focusDay)}{focusDay===today&&<em> · hoy</em>}</h3>
      {dayEntries.length?<ul>{dayEntries.map(entry=><li key={entry.id}><button type="button" className={styles.dayRow} data-family={entry.family}
        aria-label={`${entry.kind} · ${entry.plate} · ${entry.title} · ${entryPeriod(entry)}`} onClick={()=>openEntry(entry)}>
        <em className={styles.code} aria-hidden="true">{entry.code}</em>
        <span><strong>{entry.plate} · {entry.kind}</strong><span>{entry.title}</span><small>{entryPeriod(entry)}</small></span></button></li>)}</ul>
      :<div className={styles.dayEmpty}><p>Sin reservas ni bloqueos este día</p>
        {canSchedule&&onSchedule&&<Button variant="outline" size="sm" onClick={onSchedule}><CalendarPlus size={15} aria-hidden="true"/> Programar en la agenda</Button>}</div>}
    </section>
    <div className={styles.bookings}>{page.items.map(r=>{const car=vehicles.find(v=>v.id===r.vehicle_id);return <article key={r.id} className={`calendar-booking ${styles.booking}${selected===r.id?' selected':''}`}>
      <button className="calendar-booking-select" aria-pressed={selected===r.id} onClick={()=>select(r.id)}>
        <VehicleImage vehicleId={r.vehicle_id} plate={car?.plate??''} fileId={car?.primaryPhotoId} size="thumbnail"/>
        <div><strong>{car?.plate||'Sin placa'} · {car?.brand} {car?.model}</strong><span>{r.customer_snapshot.name}</span></div>
      </button><div className="calendar-booking-period">{period(r.starts_at,r.ends_at)}</div>
      <div className="calendar-booking-bottom"><Badge tone={rentalWorkflow(r,commitments).tone}>{rentalWorkflow(r,commitments).label}</Badge>
        <button className="text-link" onClick={()=>onOpen(r.id)}>{r.rental_state==='Preparado'?'Ver reserva':'Ver alquiler'} →</button></div>
      {r.status==='Borrador'&&<small>El borrador no bloquea fechas hasta confirmarlo.</small>}
    </article>;})}{!bookings.length&&<div className="calendar-no-bookings"><CalendarDays size={30}/><h3>Aún no hay reservas</h3></div>}</div>
    <Pagination {...page}/>{selection&&<div className="calendar-selection-note"><strong>Fechas seleccionadas</strong><p>{period(selection.starts_at,selection.ends_at)}</p>
      <Button variant="outline" size="sm" onClick={()=>setSelected('')}>Quitar selección</Button></div>}
  </aside></div>;
}
