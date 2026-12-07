import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalDb} from './helpers/operational-db';

const localDate=(iso:string)=>new Date(iso).toLocaleDateString('en-CA',{timeZone:'America/El_Salvador'});
const today=()=>localDate(new Date().toISOString());

test('a returned open-ended rental documents its consumed period without an extension',async()=>{
  const {db,command}=await operationalDb();
  try{
    const customer=(await command<{id:string}>('execute_command','create_customer',
      {name:'Prueba abierto',phone:'',document:'',email:'',type:'Personal'})).id;
    const vehicle=(await command<{id:string}>('execute_command','create_vehicle',{plate:'OPEN-1',vin:'',
      brand:'Test',model:'Abierto',year:2026,category:'Sedán',color:'',daily:55,km:1000,
      ownership:'Por confirmar',initialStatus:'Disponible',unverifiedFields:['daily','color'],
      ownerCustomerId:null,inRentalFleet:true,registeredHolder:'',commercialLine:''})).id;
    const startsAt=new Date(Date.now()-3*3600000).toISOString();
    const draft=await command<{id:string;version:number}>('execute_reservation_command','create',
      {customerId:customer,vehicleId:vehicle,startsAt,endsAt:null,openEnded:true,dailyRate:'55',cleaningMinutes:0});
    const confirmed=await command<{id:string;version:number}>('execute_reservation_command','confirm',
      {reservationId:draft.id,expectedVersion:draft.version});
    const departed=await command<{reservation:{version:number}}>('execute_rental_command','depart',
      {reservationId:confirmed.id,expectedVersion:confirmed.version,km:1000,fuel:50,condition:'bien',
        accessories:'',evidence:'prueba'});
    const returned=await command<{reservation:{version:number;rental_state:string};return:{occurred_at:string}}>('execute_rental_command','return',
      {reservationId:confirmed.id,expectedVersion:departed.reservation.version,km:1050,fuel:50,
        condition:'bien',accessories:'',evidence:'prueba'});
    assert.equal(returned.reservation.rental_state,'Devuelto');

    const period={reservationId:confirmed.id,expectedVersion:returned.reservation.version,
      startsOn:localDate(startsAt),endsOn:localDate(returned.return.occurred_at),
      date:today(),dueOn:today(),amount:'110',reason:'Período consumido al devolver'};
    const saved=await command<{document_id:string}>('execute_reservation_command','period',period);
    const document=(await db.query<{amount:string;reservation_id:string}>(
      'select amount,reservation_id from public.billing_documents where id=$1',[saved.document_id])).rows[0];
    assert.equal(Number(document.amount),110);
    assert.equal(document.reservation_id,confirmed.id);
    const rows=(await db.query<{starts_on:string;ends_on:string}>(
      'select starts_on,ends_on from public.rental_periods where reservation_id=$1',[confirmed.id])).rows;
    const dateOnly=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
    assert.equal(rows.length,1);
    assert.equal(dateOnly(rows[0].starts_on),period.startsOn);

    // A zero amount is not a document: the free agreement is handled by the agreement, not by
    // inventing a $0.00 charge.
    await assert.rejects(command('execute_reservation_command','period',{...period,amount:'0'}),
      /INVALID_BILLING_AMOUNT_DATE/);
    // Overlapping issued periods remain rejected by the database.
    await assert.rejects(command('execute_reservation_command','period',{...period,amount:'10'}),
      /exclusion|conflicting key/i);
  }finally{await db.close();}
});
