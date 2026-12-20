import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accountOf,customerAccounts,owingOperations,unissuedTotal} from '../src/controladores/open-accounts';
import {operationalDb} from './helpers/operational-db';
import type {UnissuedRental} from '../src/lib/supabase/open-accounts';

const day=(shift=0):string=>new Date(Date.now()+shift*86400000).toLocaleDateString('en-CA',{timeZone:'America/El_Salvador'});

test('a customer owes what was issued plus the agreed work and rentals nobody issued',()=>{
  const accounts=customerAccounts([{current_customer_id:'a',balance:10.1,days_overdue:3},{current_customer_id:'a',balance:0.2,days_overdue:0}] as never,
    [{orderId:'OT-1',unbilled:100.05},{orderId:'OT-2',unbilled:7}] as never,[{customerId:'a',amount:20}] as never,
    [{id:'OT-1',customerId:'a'},{id:'OT-2',customerId:null}]);
  assert.deepEqual(accountOf(accounts,'a'),{issued:10.3,unissued:120.05,overdue:10.1,owed:130.35});
  assert.equal(accountOf(accounts,'b').owed,0);assert.equal(accounts.size,1);
  assert.equal(unissuedTotal([{unbilled:0.1}],[{amount:0.2}]),0.3);
});
test('the collector sees every operation that still owes, issued or only agreed',()=>{
  const owing=owingOperations([{order_id:'OT-1',reservation_id:null,balance:5},{order_id:'OT-2',reservation_id:null,balance:0},{order_id:null,reservation_id:'r1',balance:0.01}] as never,
    [{orderId:'OT-3',unbilled:100},{orderId:'OT-4',unbilled:0}],[{reservationId:'r2',amount:20},{reservationId:'r3',amount:0}]);
  assert.deepEqual([...owing].sort(),['OT-1','OT-3','r1','r2']);
});
test('a rental that nobody charged is listed until its agreed total is issued',async()=>{
  const {db,command,rpc,asUser,technician,owner}=await operationalDb();
  try{
    const customer=await command<{id:string}>('execute_command','create_customer',{name:'Cliente alquiler',phone:'78901999',type:'Personal'});
    const car=await command<{id:string}>('execute_command','create_vehicle',{plate:'ALQ-900',brand:'Test',model:'Car',year:2026,category:'Sedán',color:'White',daily:50,km:100,ownership:'Propio'});
    const draft=await command<{id:string;version:number;total:number}>('execute_reservation_command','create',{vehicleId:car.id,customerId:customer.id,
      startsAt:new Date(Date.now()-3600000).toISOString(),endsAt:new Date(Date.now()+86400000*2).toISOString(),dailyRate:'50',cleaningMinutes:30});
    const list=()=>rpc<UnissuedRental[]>('unissued_rentals',{});
    assert.deepEqual(await list(),[]);
    const booking=await command<{version:number}>('execute_reservation_command','confirm',{reservationId:draft.id,expectedVersion:draft.version});
    const agreed=Number(draft.total);
    assert.deepEqual((await list()).map(row=>[row.customerId,Number(row.amount),row.handedOver]),[[customer.id,agreed,false]]);
    await command('execute_rental_command','depart',{reservationId:draft.id,expectedVersion:booking.version,km:'100',fuel:'100',condition:'Sin daños',accessories:'Repuesto',evidence:'Entrega'});
    assert.equal((await list())[0].handedOver,true);
    await command('execute_billing_command','issue',{reservationId:draft.id,amount:'40',date:day(),dueOn:day(),description:'Primer período'});
    assert.deepEqual((await list()).map(row=>[Number(row.issued),Number(row.amount)]),[[40,agreed-40]]);
    await command('execute_billing_command','issue',{reservationId:draft.id,amount:String(agreed-40),date:day(),dueOn:day(),description:'Resto'});
    assert.deepEqual(await list(),[]);
    await asUser(technician);await assert.rejects(list(),/PERMISSION_DENIED/);await asUser(owner);
  }finally{await db.close();}
});
