import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalDb} from './helpers/operational-db';
import type {BudgetExecution} from '../src/lib/supabase/budget-execution';
import type {CashDiary} from '../src/lib/supabase/diary';

const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/El_Salvador'}).format(new Date());

test('Budget execution: every expense lands on its budget line or is visible outside of it',async t=>{
  const {db,command,rpc,asUser,owner,technician}=await operationalDb();
  const call=<T=Record<string,unknown>>(name:string,payload:Record<string,unknown>,key=crypto.randomUUID())=>
    rpc<T>(name,{payload:JSON.stringify(payload),idempotency_key:key});
  const execution=async(orderId:string)=>(await rpc<BudgetExecution[]>('budget_execution',{order_id:orderId}))[0];
  try{
    const customer=await command<{id:string}>('execute_command','create_customer',{name:'Cliente llantas',phone:'',type:'Personal'});
    const car=await command<{id:string}>('execute_command','create_vehicle',{plate:'LLA-001',brand:'Test',model:'Car',year:2026,
      category:'SUV',color:'White',daily:0,km:100,ownership:'Cliente',ownerCustomerId:customer.id,inRentalFleet:false});
    const job=await command<{id:string}>('execute_command','receive_vehicle',{customerId:customer.id,vehicleId:car.id,area:'Mecánica',service:'Llantas y puerta'});
    const lines=[{description:'Llantas',kind:'Material',quantity:'4',unitPrice:'150',unitCost:'100'},
      {description:'Puerta',kind:'Material',quantity:'1',unitPrice:'700',unitCost:'500'}];
    const draft=await call<{id:string}>('record_connected_quote',{orderId:job.id,parentId:null,reason:'Inicial',lines});
    const expense={orderId:job.id,category:'Repuestos',date:today,method:'Efectivo',account:'Caja principal'};
    const line=(estimateId:string,lineIndex:number)=>({kind:'line',estimateId,lineIndex});

    await t.test('an expense on a draft line is reflected there and waits for the approval',async()=>{
      const payload={...expense,concept:'Dos llantas',amount:'200',relation:line(draft.id,0)};
      const key=crypto.randomUUID();const saved=await call<{cost:{disposition:string}}>('record_workshop_expense',payload,key);
      assert.deepEqual(await call('record_workshop_expense',payload,key),saved);
      assert.equal(saved.cost.disposition,'Pendiente');
      const report=await execution(job.id);
      assert.equal(report.quoteStatus,'Borrador');
      assert.deepEqual(report.lines.map(row=>[row.description,row.planned,row.actual]),[['Llantas',400,200],['Puerta',500,0]]);
      assert.equal(report.lines[0].costs[0].method,'Efectivo');
      assert.equal(report.actual,200);assert.equal(report.budgeted,900);
    });
    await t.test('approving the budget includes the linked expenses without another question',async()=>{
      await command('execute_estimate_command','approve',{estimateId:draft.id,approverName:'Cliente',evidence:'Aceptado'});
      const cost=(await db.query<{disposition:string;estimate_id:string}>('select disposition,estimate_id from public.workshop_costs where order_id=$1',[job.id])).rows[0];
      assert.deepEqual(cost,{disposition:'Incluido',estimate_id:draft.id});
    });
    await t.test('a purchase on credit counts as cost, owes the supplier and moves no cash',async()=>{
      const before=await rpc<CashDiary>('cash_diary',{from_date:today,to_date:today});
      await assert.rejects(call('record_workshop_expense',{...expense,method:'Crédito',concept:'Puerta',amount:'550',relation:line(draft.id,1)}),/SUPPLIER_REQUIRED/);
      await call('record_workshop_expense',{...expense,method:'Crédito',supplier:'Repuestos SA',concept:'Puerta',amount:'550',relation:line(draft.id,1)});
      const after=await rpc<CashDiary>('cash_diary',{from_date:today,to_date:today});
      assert.equal(after.outgoing,before.outgoing);
      const report=await execution(job.id);
      assert.equal(report.lines[1].actual,550);assert.equal(report.supplierPending,550);
      assert.equal(report.actual,750);assert.equal(report.lines[1].costs[0].method,'Crédito');
    });
    await t.test('an unforeseen expense stays visible outside the budget',async()=>{
      await call('record_workshop_expense',{...expense,method:'Tarjeta',concept:'Grúa',amount:'40',relation:{kind:'business'}});
      await assert.rejects(call('record_workshop_expense',{...expense,concept:'Sensor',amount:'60',relation:{kind:'extra'}}),/EXTRA_PRICE_REQUIRED/);
      await call('record_workshop_expense',{...expense,method:'Transferencia',concept:'Sensor',amount:'60',relation:{kind:'extra',price:'95'}});
      const report=await execution(job.id);
      assert.deepEqual(report.outside.map(row=>[row.description,row.group,row.proposedPrice]).sort(),
        [['Grúa','business',null],['Sensor','proposed',95]]);
      assert.equal(report.actual,850);
      assert.equal(report.price,1300);assert.equal(report.margin,450);
      // Llantas still owes 200 of its 400 plan; Puerta already went 50 over its plan.
      assert.equal(report.projectedMargin,250);
    });
    await t.test('approving the extra charges it once and puts its cost on its own line',async()=>{
      const proposal=(await db.query<{id:string}>('select id from public.estimate_versions where order_id=$1 order by revision desc limit 1',[job.id])).rows[0];
      await command('execute_estimate_command','approve',{estimateId:proposal.id,approverName:'Cliente',evidence:'Acepta el sensor'});
      const report=await execution(job.id);
      assert.equal(report.unbilled,1395);assert.equal(report.billed,0);
      assert.equal(report.price,1395);assert.equal(report.actual,850);assert.equal(report.margin,545);
      assert.deepEqual(report.lines.map(row=>[row.description,row.actual]),[['Llantas',200],['Puerta',550],['Sensor',60]]);
      assert.deepEqual(report.outside.map(row=>row.description),['Grúa']);
    });
    await t.test('a deposit on a credit purchase pays part now and keeps the exact debt',async()=>{
      const credit={...expense,method:'Crédito',supplier:'Repuestos SA',concept:'Espejo',amount:'80',relation:{kind:'business'}};
      await assert.rejects(call('record_workshop_expense',{...credit,deposit:{amount:'80',method:'Efectivo',account:'Caja principal'}}),/INVALID_DEPOSIT/);
      const before=(await rpc<CashDiary>('cash_diary',{from_date:today,to_date:today})).outgoing;
      await call('record_workshop_expense',{...credit,deposit:{amount:'30',method:'Efectivo',account:'Caja principal'}});
      assert.equal((await rpc<CashDiary>('cash_diary',{from_date:today,to_date:today})).outgoing,before+30);
      const report=await execution(job.id);
      assert.equal(report.supplierPending,600);assert.equal(report.actual,930);
    });
    await t.test('the link follows the line into a new budget version even when its position changes',async()=>{
      const current=(await execution(job.id)).quoteId;
      const sensor={description:'Sensor',kind:'Material',quantity:'1',unitPrice:'95',unitCost:'60'};
      const next=await call<{id:string}>('record_connected_quote',{orderId:job.id,parentId:current,reason:'Reordenado',
        lines:[{description:'Pintura',kind:'Material',quantity:'1',unitPrice:'90',unitCost:'50'},sensor,lines[1],lines[0]]});
      assert.equal((await execution(job.id)).quoteId,current,'the approved scope governs until the new one is approved');
      await command('execute_estimate_command','approve',{estimateId:next.id,approverName:'Cliente',evidence:'Aceptado'});
      const report=await execution(job.id);
      assert.equal(report.quoteId,next.id);
      assert.deepEqual(report.lines.map(row=>[row.description,row.actual]),[['Pintura',0],['Sensor',60],['Puerta',550],['Llantas',200]]);
      await assert.rejects(call('record_workshop_expense',{...expense,concept:'Llanta',amount:'10',relation:line(draft.id,0)}),/BUDGET_VERSION_CHANGED/);
    });
    await t.test('an expense captured without a line can be assigned later, guarded by its version',async()=>{
      await call('record_workshop_expense',{...expense,concept:'Pintura base',amount:'30',relation:{kind:'review'}});
      let report=await execution(job.id);const loose=report.outside.find(row=>row.group==='review')!;
      assert.equal(loose.description,'Pintura base');
      const payload={costId:loose.id,expectedVersion:loose.version,relation:line(report.quoteId!,0)};
      await call('assign_budget_cost',payload);
      await assert.rejects(call('assign_budget_cost',payload),/VERSION_CONFLICT/);
      report=await execution(job.id);
      assert.equal(report.lines[0].actual,30);assert.equal(report.outside.some(row=>row.group==='review'),false);
    });
    await t.test('the diary exposes the payment method of each cash event',async()=>{
      const diary=await rpc<CashDiary>('cash_diary',{from_date:today,to_date:today});
      assert.deepEqual([...new Set(diary.rows.map(row=>row.method))].sort(),['Efectivo','Tarjeta','Transferencia']);
    });
    await t.test('no dollar is lost: lines plus outside always equal every recorded cost',async()=>{
      const report=await execution(job.id);
      const stored=(await db.query<{n:string}>('select sum(amount)::text n from public.workshop_costs where order_id=$1',[job.id])).rows[0].n;
      const onLines=report.lines.reduce((sum,row)=>sum+row.actual,0);
      const outside=report.outside.reduce((sum,row)=>sum+row.amount,0);
      assert.equal(onLines+outside,Number(stored));assert.equal(report.actual,Number(stored));
    });
    await t.test('invalid lines, amounts, methods and dates store nothing',async()=>{
      const count=async()=>(await db.query<{n:number}>('select count(*)::int n from public.workshop_costs')).rows[0].n;
      const before=await count();const quoteId=(await execution(job.id)).quoteId!;
      for(const [change,message] of [[{relation:line(quoteId,9)},/ESTIMATE_LINE_MISMATCH/],[{relation:{kind:'other'}},/INVALID_BUDGET_RELATION/],
        [{amount:'0'},/INVALID_AMOUNT/],[{amount:'1.001'},/INVALID_AMOUNT/],[{method:'Trueque'},/INVALID_PAYMENT_METHOD/],
        [{date:'2999-01-01'},/INVALID_DATE/]] as const)
        await assert.rejects(call('record_workshop_expense',{...expense,concept:'X',amount:'5',...{relation:line(quoteId,0)},...change}),message);
      assert.equal(await count(),before);
    });
    await t.test('permissions are enforced on the server',async()=>{
      await asUser(technician);
      await assert.rejects(rpc('budget_execution',{order_id:job.id}),/PERMISSION_DENIED/);
      await assert.rejects(call('record_workshop_expense',{...expense,concept:'X',amount:'5',relation:{kind:'review'}}),/PERMISSION_DENIED/);
      await assert.rejects(call('assign_budget_cost',{costId:crypto.randomUUID(),expectedVersion:1,relation:{kind:'review'}}),/PERMISSION_DENIED/);
      await asUser(owner);
    });
  }finally{await db.close();}
});

test('Budget execution: internal maintenance measures cost, never a sale',async()=>{
  const {db,command,rpc}=await operationalDb();
  try{
    const car=await command<{id:string}>('execute_command','create_vehicle',{plate:'INT-001',brand:'Test',model:'Fleet',year:2026,
      category:'SUV',color:'White',daily:30,km:100,ownership:'Propio',inRentalFleet:true});
    const job=await command<{id:string}>('execute_command','receive_vehicle',{vehicleId:car.id,internalJob:true,area:'Mecánica',service:'Frenos'});
    const call=<T=Record<string,unknown>>(name:string,payload:Record<string,unknown>)=>
      rpc<T>(name,{payload:JSON.stringify(payload),idempotency_key:crypto.randomUUID()});
    const quote=await call<{id:string}>('record_connected_quote',{orderId:job.id,parentId:null,reason:'Interno',
      lines:[{description:'Pastillas',kind:'Material',quantity:'1',unitPrice:'0',unitCost:'80'}]});
    const base={orderId:job.id,concept:'Pastillas',category:'Repuestos',amount:'70',date:today,method:'Efectivo',account:'Caja principal'};
    const saved=await call<{cost:{disposition:string}}>('record_workshop_expense',{...base,relation:{kind:'line',estimateId:quote.id,lineIndex:0}});
    assert.equal(saved.cost.disposition,'Interno');
    await assert.rejects(call('record_workshop_expense',{...base,relation:{kind:'extra',price:'90'}}),/INTERNAL_VEHICLE_NOT_A_SALE/);
    const report=(await rpc<BudgetExecution[]>('budget_execution',{order_id:job.id}))[0];
    assert.equal(report.internal,true);assert.equal(report.lines[0].actual,70);assert.equal(report.margin,null);
  }finally{await db.close();}
});
