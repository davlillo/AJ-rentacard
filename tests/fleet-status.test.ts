import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fleetStatus,releasableFromWorkshop} from '../src/controladores/fleet-status';
import type {ReservationHistory,Vehicle} from '../src/types';

const car:Vehicle={id:'car',plate:'P123',brand:'Nissan',model:'Versa',year:2020,category:'Sedán',color:'White',
  daily:35,km:100,status:'Disponible',inRentalFleet:true};
const now=Date.parse('2026-10-30T12:00:00Z');
const booking:ReservationHistory={id:'booking',vehicleId:'car',customerId:'customer',start:'2026-11-01T12:00:00Z',
  end:'2026-11-03T12:00:00Z',status:'Confirmada',rentalState:'Preparado'};

test('Fleet filters: only a confirmed upcoming/prepared reservation marks an available car reserved',()=>{
  assert.equal(fleetStatus(car,[],now),'Disponible');
  assert.equal(fleetStatus(car,[booking],now),'Reservado');
  assert.equal(fleetStatus(car,[{...booking,end:'infinity'}],now),'Reservado');
  for(const ignored of [{...booking,status:'Borrador'},{...booking,status:'Cancelada'},
    {...booking,rentalState:'Devuelto'},{...booking,end:'2026-10-29T12:00:00Z'},
    {...booking,vehicleId:'other'}])assert.equal(fleetStatus(car,[ignored],now),'Disponible');
});

test('Fleet filters preserve physical rental/workshop states even if another reservation is pending',()=>{
  assert.equal(fleetStatus({...car,status:'Alquilado'},[booking],now),'Alquilado');
  assert.equal(fleetStatus({...car,status:'En taller'},[booking],now),'En taller');
});

test('A vehicle that is back but not checked is waiting to be released, not in the workshop',()=>{
  const inside={...car,status:'En taller' as const};
  const job=(status:string)=>({vehicleId:'car',status});
  assert.equal(fleetStatus({...inside,readiness_hold:true},[],now),'Por liberar');
  assert.equal(fleetStatus(inside,[],now,[job('Entregado')]),'Por liberar');
  assert.equal(fleetStatus(inside,[],now,[job('Entregado'),job('Diagnóstico')]),'En taller');
  assert.equal(fleetStatus(inside,[],now,[job('Entregado'),{vehicleId:'other',status:'Diagnóstico'}]),'Por liberar');
  // Without a job on record nothing proves that the work ended.
  assert.equal(fleetStatus(inside,[],now,[]),'En taller');
});
test('Only a vehicle out of the workshop, without a rental review, offers to be made available there',()=>{
  const inside={...car,status:'En taller' as const};
  assert.equal(releasableFromWorkshop(inside,[{vehicleId:'car',status:'Entregado'}]),true);
  assert.equal(releasableFromWorkshop({...inside,readiness_hold:true},[{vehicleId:'car',status:'Entregado'}]),false);
  assert.equal(releasableFromWorkshop(inside,[{vehicleId:'car',status:'Control de calidad'}]),false);
  assert.equal(releasableFromWorkshop(car,[{vehicleId:'car',status:'Entregado'}]),false);
});
