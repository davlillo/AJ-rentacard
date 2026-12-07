import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalDb} from './helpers/operational-db';

const fleetPayload=(plate:string)=>({plate,vin:'',brand:'Test',model:'Flota',year:2026,category:'Sedán',
  color:'',daily:0,km:0,ownership:'Por confirmar',initialStatus:'Disponible',
  unverifiedFields:['km','daily','color','ownership'],ownerCustomerId:null,inRentalFleet:true,
  registeredHolder:'',commercialLine:''});

test('a fleet vehicle persists, reappears in a fresh read and the rental filter sees it',async()=>{
  const {db,command}=await operationalDb();
  try{
    const created=await command<{id:string}>('execute_command','create_vehicle',fleetPayload('NEW-FLEET-1'));
    const saved=(await db.query<{status:string;in_rental_fleet:boolean;unverified_fields:string[]}>(
      'select status,in_rental_fleet,unverified_fields from public.vehicles where id=$1',[created.id])).rows[0];
    assert.equal(saved.status,'Disponible');
    assert.equal(saved.in_rental_fleet,true);
    assert.ok(saved.unverified_fields.includes('km'),'an unconfirmed odometer is preserved, never invented');

    // The list is a fresh read: the same predicate as the rental selector includes the new unit.
    const fleet=(await db.query<{id:string}>('select id from public.vehicles where in_rental_fleet order by plate')).rows;
    assert.ok(fleet.some(row=>row.id===created.id));
    const rentalSelector=(await db.query<{id:string}>(
      "select id from public.vehicles where in_rental_fleet and not readiness_hold")).rows;
    assert.ok(rentalSelector.some(row=>row.id===created.id));

    // A general registration is not a rental unit: it saves, but stays out of the fleet selector.
    const general=await command<{id:string}>('execute_command','create_vehicle',{...fleetPayload('GENERAL-1'),
      initialStatus:'Por confirmar',inRentalFleet:false,unverifiedFields:['km','daily','color','ownership','status']});
    const other=(await db.query<{in_rental_fleet:boolean;status:string}>(
      'select in_rental_fleet,status from public.vehicles where id=$1',[general.id])).rows[0];
    assert.equal(other.in_rental_fleet,false);
    assert.equal(other.status,'Por confirmar');
    const visible=(await db.query('select id from public.vehicles where in_rental_fleet and id=$1',[general.id])).rows;
    assert.equal(visible.length,0);

    // A duplicate plate is rejected: the data layer must surface that conflict, not a fake success.
    await assert.rejects(command('execute_command','create_vehicle',fleetPayload('NEW-FLEET-1')),
      /vehicles_known_plate_key/);
  }finally{await db.close();}
});
