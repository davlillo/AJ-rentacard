import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalDb} from './helpers/operational-db';

const hours=(value:number)=>new Date(Date.now()+value*3600000).toISOString();

test('the departure guard reports the exact blocker and still enforces it',async()=>{
  const {db,command,asUser,owner}=await operationalDb();
  try{
    const customer=(await command<{id:string}>('execute_command','create_customer',
      {name:'Prueba salida',phone:'',document:'',email:'',type:'Personal'})).id;
    let plate=0;
    async function fleetVehicle(){
      plate+=1;
      return(await command<{id:string}>('execute_command','create_vehicle',{plate:`GUARD-${plate}`,vin:'',
        brand:'Test',model:'Guard',year:2026,category:'Sedán',color:'',daily:50,km:1000,ownership:'Por confirmar',
        initialStatus:'Disponible',unverifiedFields:['daily','color'],ownerCustomerId:null,inRentalFleet:true,
        registeredHolder:'',commercialLine:''})).id;
    }
    async function confirmed(starts:string,ends:string){
      const vehicleId=await fleetVehicle();
      const draft=await command<{id:string;version:number}>('execute_reservation_command','create',
        {customerId:customer,vehicleId,startsAt:starts,endsAt:ends,dailyRate:'50',cleaningMinutes:0});
      const saved=await command<{id:string;version:number}>('execute_reservation_command','confirm',
        {reservationId:draft.id,expectedVersion:draft.version});
      return{id:saved.id,version:saved.version,vehicleId};
    }
    const depart=(booking:{id:string;version:number},km=1000)=>command('execute_rental_command','depart',
      {reservationId:booking.id,expectedVersion:booking.version,km,fuel:50,condition:'bien',accessories:'',evidence:'prueba'});

    const ended=await confirmed(hours(-2),hours(-1));
    await assert.rejects(depart(ended),/RENTAL_ENDED/);

    const future=await confirmed(hours(1),hours(2));
    await assert.rejects(depart(future),/RENTAL_NOT_STARTED/);

    const busy=await confirmed(hours(-1),hours(1));
    await db.exec('reset role');
    await db.query("update public.vehicles set status='En taller' where id=$1",[busy.vehicleId]);
    await asUser(owner);
    await assert.rejects(depart(busy),/RENTAL_VEHICLE_UNAVAILABLE/);

    const held=await confirmed(hours(-1),hours(1));
    await db.exec('reset role');
    await db.query('update public.vehicles set readiness_hold=true where id=$1',[held.vehicleId]);
    await asUser(owner);
    await assert.rejects(depart(held),/RENTAL_VEHICLE_NOT_READY/);

    const ok=await confirmed(hours(-1),hours(1));
    const departed=await depart(ok) as {reservation:{rental_state:string}};
    assert.equal(departed.reservation.rental_state,'Entregado');
    await assert.rejects(depart({id:ok.id,version:ok.version+1}),/RENTAL_NOT_PREPARED/);
  }finally{await db.close();}
});
