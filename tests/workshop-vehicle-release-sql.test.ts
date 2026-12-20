import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {operationalDb} from './helpers/operational-db';

interface Car{id:string;version:number;status:string;readiness_hold:boolean;}

test('A fleet vehicle that leaves the workshop can be made available again',async t=>{
  const {db,command,rpc,asUser,owner,technician}=await operationalDb();
  const car=async(id:string)=>(await db.query<Car>('select id,version,status,readiness_hold from public.vehicles where id=$1',[id])).rows[0];
  const release=async(payload:Record<string,unknown>,key=crypto.randomUUID())=>
    rpc<Car>('release_workshop_vehicle',{payload:JSON.stringify(payload),idempotency_key:key});
  try{
    const created=await command<{id:string}>('execute_command','create_vehicle',{plate:'PRO-001',brand:'Test',model:'Propio',year:2026,
      category:'Sedán',color:'White',daily:30,km:100,ownership:'Propio'});
    const job=await command<{id:string}>('execute_command','receive_vehicle',{customerId:null,vehicleId:created.id,area:'Mecánica',service:'Mantenimiento',internalJob:true});

    await t.test('an open job keeps the vehicle in the workshop',async()=>{
      const before=await car(created.id);
      await assert.rejects(release({vehicleId:created.id,expectedVersion:before.version,note:'Limpio'}),/VEHICLE_STILL_COMMITTED/);
      assert.equal((await car(created.id)).status,'En taller');
    });
    await db.exec('reset role');
    await db.query("update public.work_orders set status='Entregado' where id=$1",[job.id]);
    await db.query("update public.vehicle_commitments set ends_at=clock_timestamp() where order_id=$1",[job.id]);
    await asUser(owner);

    await t.test('it asks for the condition, the live version and the permission',async()=>{
      const now=await car(created.id);
      await assert.rejects(release({vehicleId:created.id,expectedVersion:now.version,note:' '}),/RELEASE_NOTE_REQUIRED/);
      await assert.rejects(release({vehicleId:created.id,expectedVersion:now.version+5,note:'Limpio'}),/VERSION_CONFLICT/);
      await asUser(technician);
      await assert.rejects(release({vehicleId:created.id,expectedVersion:now.version,note:'Limpio'}),/PERMISSION_DENIED/);
      await asUser(owner);
    });
    await t.test('it becomes available once, leaves its note in the history and can be rented',async()=>{
      const now=await car(created.id);const payload={vehicleId:created.id,expectedVersion:now.version,note:'Limpio y probado'};
      const key=crypto.randomUUID();const result=await release(payload,key);
      assert.equal(result.status,'Disponible');assert.deepEqual(await release(payload,key),result);
      assert.equal((await car(created.id)).version,now.version+1);
      const notes=(await db.query<{reason:string;active:boolean}>("select reason,active from public.vehicle_commitments where vehicle_id=$1 and kind='Limpieza'",[created.id])).rows;
      assert.deepEqual(notes,[{reason:'Disponible tras el taller: Limpio y probado',active:false}]);
      const free=(await db.query<{id:string}>("select id from public.rental_alternatives(now()+interval '1 hour',now()+interval '1 day')")).rows;
      assert.ok(free.some(row=>row.id===created.id));
      await assert.rejects(release({vehicleId:created.id,expectedVersion:now.version+1,note:'Otra vez'}),/VEHICLE_NOT_IN_WORKSHOP/);
    });
    await t.test('a vehicle returned from a rental keeps its own review',async()=>{
      const now=await car(created.id);
      await db.exec('reset role');await db.query("update public.vehicles set status='En taller',readiness_hold=true where id=$1",[created.id]);await asUser(owner);
      await assert.rejects(release({vehicleId:created.id,expectedVersion:now.version,note:'Limpio'}),/RETURN_CLEANING_REQUIRED/);
    });
    await t.test('the rollback removes only the new command',async()=>{
      await db.exec('reset role');await db.exec(readFileSync('supabase/rollback/20261219000400_release_workshop_vehicle.sql','utf8'));
      assert.equal((await db.query("select 1 from pg_proc where proname='release_workshop_vehicle'")).rows.length,0);
    });
  }finally{await db.close();}
});
