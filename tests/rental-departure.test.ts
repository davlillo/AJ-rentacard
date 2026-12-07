import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rentalDepartureReadiness} from '../src/controladores/rental-departure';
import type {Reservation} from '../src/lib/supabase/reservations';

const booking={id:'rental',version:4,status:'Confirmada',rental_state:'Preparado',
  starts_at:'2026-12-03T21:10:00-06:00',ends_at:'2026-12-03T21:11:00-06:00',
  daily_rate:55,total:55} as Reservation;
const available={status:'Disponible',readiness_hold:false};
const at=(iso:string)=>Date.parse(iso);

test('a confirmed rental inside its interval with an available vehicle is ready',()=>{
  const start=rentalDepartureReadiness(booking,available,at('2026-12-04T03:10:00Z'));
  assert.deepEqual(start,{ready:true,blocker:null,message:'',action:null});
  // The server boundary is [starts_at, ends_at): the exact start is allowed.
  assert.equal(rentalDepartureReadiness(booking,available,at('2026-12-04T03:10:00Z')).ready,true);
});

test('the departure blocker names the real cause with one next action',()=>{
  const early=rentalDepartureReadiness(booking,available,at('2026-12-04T03:00:00Z'));
  assert.equal(early.blocker,'before-interval');assert.equal(early.action,'wait');
  assert.match(early.message,/todavía no comienza/);

  const late=rentalDepartureReadiness(booking,available,at('2026-12-04T03:11:00Z'));
  assert.equal(late.blocker,'after-interval');assert.equal(late.action,'correct-end');
  assert.match(late.message,/terminó/);

  const draft=rentalDepartureReadiness({...booking,status:'Borrador'},available,at('2026-12-04T03:10:30Z'));
  assert.equal(draft.blocker,'not-confirmed');assert.equal(draft.action,'confirm');

  const delivered=rentalDepartureReadiness({...booking,rental_state:'Entregado'},available,at('2026-12-04T03:10:30Z'));
  assert.equal(delivered.blocker,'not-prepared');assert.equal(delivered.action,null);

  const busy=rentalDepartureReadiness(booking,{status:'En taller'},at('2026-12-04T03:10:30Z'));
  assert.equal(busy.blocker,'vehicle-unavailable');assert.equal(busy.action,'review-vehicle');

  const held=rentalDepartureReadiness(booking,{status:'Disponible',readiness_hold:true},at('2026-12-04T03:10:30Z'));
  assert.equal(held.blocker,'vehicle-not-ready');assert.equal(held.action,'review-vehicle');
});

test('open-ended and offset-less timestamps keep the Salvador boundary',()=>{
  // ends_at infinity has no upper bound; only the start can still block.
  const open={...booking,open_ended:true,ends_at:'infinity'} as Reservation;
  assert.equal(rentalDepartureReadiness(open,available,at('2030-01-01T00:00:00Z')).ready,true);
  // A legacy timestamp without an offset is Salvador time, not the browser zone.
  const legacy={...booking,starts_at:'2026-12-03T21:10:00'} as Reservation;
  assert.equal(rentalDepartureReadiness(legacy,available,at('2026-12-04T03:09:59Z')).blocker,'before-interval');
  assert.equal(rentalDepartureReadiness(legacy,available,at('2026-12-04T03:10:00Z')).ready,true);
});
