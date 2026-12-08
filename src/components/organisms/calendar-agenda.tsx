'use client';
import {CalendarClock,CalendarPlus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {calendarDate} from '@/controladores/month-calendar';
import {rentalDateTime} from '@/controladores/rental-workflow';
import {scopeAllows,type CalendarEntry,type CalendarScope} from './calendar-events';
import styles from './calendar-agenda.module.css';

const DAY=86400000;
const dayHeading=(day:string)=>new Date(day+'T12:00:00Z').toLocaleDateString('es-SV',
  {weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const shortDay=(day:string)=>new Date(day+'T12:00:00Z').toLocaleDateString('es-SV',
  {day:'numeric',month:'long',timeZone:'UTC'});
const clock=(value:string)=>value==='infinity'?'sin fecha final':new Date(value)
  .toLocaleTimeString('es-SV',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'America/El_Salvador'});
export interface AgendaGroup {day:string;label:string;entries:CalendarEntry[];}

// What is happening now and what starts next, reservations and agenda commitments in one list.
// The grid answers "which day"; this answers "what comes next", which a month of cells never did.
export function agendaGroups(entries:CalendarEntry[],from:string,span:number,now:number):{
  running:CalendarEntry[];groups:AgendaGroup[];
}{
  const start=Date.parse(from+'T00:00:00-06:00');
  const limit=start+span*DAY;
  const ends=(entry:CalendarEntry)=>entry.end==='infinity'?Infinity:Date.parse(entry.end);
  const running=entries.filter(entry=>Date.parse(entry.start)<=now&&ends(entry)>now);
  const upcoming=entries.filter(entry=>{const begins=Date.parse(entry.start);
    return Number.isFinite(begins)&&begins>now&&begins<limit;});
  const days=[...new Set(upcoming.map(entry=>calendarDate(entry.start)))].sort();
  return{running,groups:days.map(day=>({day,label:dayHeading(day),
    entries:upcoming.filter(entry=>calendarDate(entry.start)===day)}))};
}

function AgendaRow({entry,onOpen,onBlock}:{entry:CalendarEntry;onOpen:(id:string)=>void;onBlock:(block:CalendarEntry['block'])=>void}){
  const period=entry.end==='infinity'?`Desde ${rentalDateTime(entry.start)} · sin fecha final`
    :`${rentalDateTime(entry.start)} → ${rentalDateTime(entry.end)}`;
  return <li><button type="button" className={styles.row} data-family={entry.family}
    aria-label={`${entry.kind} · ${entry.plate} · ${entry.title} · ${period}`}
    onClick={()=>{if(entry.reservationId)onOpen(entry.reservationId);else if(entry.block)onBlock(entry.block);}}>
    <span className={styles.code} aria-hidden="true">{entry.code}</span>
    <span className={styles.body}><strong>{entry.plate} · {entry.kind}</strong><span>{entry.title}</span>
      <small>{period}</small></span>
    <span className={styles.hours} aria-hidden="true">{clock(entry.start)}</span>
  </button></li>;
}

export function CalendarAgenda({entries,from,span=14,scope,onOpen,onBlock,onSchedule,canSchedule}:{
  entries:CalendarEntry[];from:string;span?:number;scope:CalendarScope;onOpen:(id:string)=>void;
  onBlock:(block:CalendarEntry['block'])=>void;onSchedule?:()=>void;canSchedule?:boolean;
}){
  const visible=entries.filter(entry=>scopeAllows(scope,entry.family));
  const {running,groups}=agendaGroups(visible,from,span,Date.now());
  const total=running.length+groups.reduce((count,group)=>count+group.entries.length,0);
  return <section className={styles.agenda} aria-label="Agenda de los próximos días">
    <header><div className={styles.title}><CalendarClock size={18} aria-hidden="true"/>
      <div><h2>Qué viene</h2><p>Próximos {span} días desde el {shortDay(from)}</p></div></div>
      <p className={styles.count} aria-live="polite">{total} {total===1?'evento':'eventos'}</p></header>
    {!total?<div className={styles.empty}><h3>Sin reservas ni bloqueos en estos {span} días</h3>
      {canSchedule&&onSchedule&&<Button variant="outline" size="sm" onClick={onSchedule}>
        <CalendarPlus size={15} aria-hidden="true"/> Programar en la agenda</Button>}</div>
    :<div className={styles.groups}>
      {!!running.length&&<section aria-label="En curso ahora"><h3>En curso ahora</h3>
        <ul>{running.map(entry=><AgendaRow key={'now-'+entry.id} entry={entry} onOpen={onOpen} onBlock={onBlock}/>)}</ul></section>}
      {groups.map(group=><section key={group.day} aria-label={`Eventos del ${group.label}`}><h3>{group.label}</h3>
        <ul>{group.entries.map(entry=><AgendaRow key={group.day+entry.id} entry={entry} onOpen={onOpen} onBlock={onBlock}/>)}</ul></section>)}
    </div>}
  </section>;
}
