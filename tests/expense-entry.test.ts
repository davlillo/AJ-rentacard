import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accountGroups,cashBoxMismatch,knownAccounts,methodTotals,suggestedAccount} from '../src/controladores/payment-methods';
import {spendGap,budgetRelation,choiceOf,estimatedProfit,expenseTarget,pendingSpend,unregisteredSpend,lineProgress,lineTargetId,workResult,workshopExpenseError,
  type WorkshopExpenseDraft} from '../src/controladores/expense-entry';
import type {BudgetCost,BudgetExecution} from '../src/lib/supabase/budget-execution';

const draft:WorkshopExpenseDraft={choice:'line:0',price:'',amount:'100',credit:false,supplier:'',deposit:'',account:'Caja principal'};
const job=(extra:Partial<BudgetExecution>):BudgetExecution=>({orderId:'OT-1',service:'',status:'En proceso',internal:false,vehicleId:'v',
  quoteId:'q1',quoteFolio:1,revision:1,quoteStatus:'Aprobado',price:900,budgeted:600,costComplete:true,actual:0,outsideActual:0,
  supplierPending:0,billed:0,receivable:0,unbilled:0,margin:900,projectedMargin:300,lines:[],outside:[],...extra});

test('method totals add up to the exact cash totals and keep unknown methods visible',()=>{
  const rows=[{method:'Tarjeta',inflow:0.1,outflow:0},{method:'Tarjeta',inflow:0.2,outflow:0},{method:'Efectivo',inflow:0,outflow:40},
    {method:null,inflow:0,outflow:5},{method:null,inflow:0,outflow:0}];
  assert.deepEqual(methodTotals(rows),[
    {method:'Efectivo',income:0,outgoing:40,net:-40,count:1},
    {method:'Tarjeta',income:0.3,outgoing:0,net:0.3,count:2},
    {method:'Sin especificar',income:0,outgoing:5,net:-5,count:1}]);
});
test('accounts are offered once, with the main box first',()=>{
  assert.deepEqual(knownAccounts(['Banco',' Banco ',null],['Caja principal','Ahorro']),['Caja principal','Ahorro','Banco']);
});
test('the account follows the last use of the same method and never guesses a bank',()=>{
  const history=[{method:'Transferencia',account:'Banco A',date:'2026-12-01'},{method:'Transferencia',account:'Banco B',date:'2026-12-09'}];
  assert.equal(suggestedAccount('Transferencia',history),'Banco B');
  assert.equal(suggestedAccount('Efectivo',history),'Caja principal');
  assert.equal(suggestedAccount('Tarjeta',history),'');
  // A card once recorded in the cash box is a mistake, not a habit to repeat.
  const wrong=[{method:'Tarjeta',account:'Banco A',date:'2026-12-01'},{method:'Tarjeta',account:'Caja principal',date:'2026-12-09'}];
  assert.equal(suggestedAccount('Tarjeta',wrong),'Banco A');
  assert.equal(cashBoxMismatch('Tarjeta','Caja principal'),true);assert.equal(cashBoxMismatch('Efectivo','Caja principal'),false);
});
test('the expense form opens on the exact job, line, vehicle or rental',()=>{
  assert.deepEqual(expenseTarget(lineTargetId('OT-7',2)),{destination:'workshop',orderId:'OT-7',vehicleId:'',reservationId:'',line:2});
  assert.equal(expenseTarget('OT-7').line,null);
  assert.equal(expenseTarget('vehicle:v1').vehicleId,'v1');
  assert.equal(expenseTarget('reservation:r1').reservationId,'r1');
  assert.equal(expenseTarget().destination,'');
});
test('line progress compares planned and spent without hiding an overrun or a missing plan',()=>{
  assert.deepEqual(lineProgress({planned:400,actual:100}),{state:'partial',left:300,percent:25});
  assert.deepEqual(lineProgress({planned:400,actual:400}),{state:'spent',left:0,percent:100});
  assert.deepEqual(lineProgress({planned:400,actual:450}),{state:'over',left:-50,percent:100});
  assert.deepEqual(lineProgress({planned:null,actual:20}),{state:'unplanned',left:null,percent:100});
  assert.equal(lineProgress({planned:400,actual:0}).state,'free');
});
test('a choice becomes the relation the server validates',()=>{
  assert.deepEqual(budgetRelation('line:1',job({}),''),{kind:'line',estimateId:'q1',lineIndex:1});
  assert.deepEqual(budgetRelation('extra',job({}),' 95 '),{kind:'extra',price:'95'});
  assert.deepEqual(budgetRelation('business',null,''),{kind:'business'});
  assert.deepEqual(budgetRelation('line:1',null,''),{kind:'review'});
  assert.equal(choiceOf({group:'review'} as BudgetCost,null),'review');
  assert.equal(choiceOf({group:'line'} as BudgetCost,3),'line:3');
});
test('the form names the one thing that is missing',()=>{
  assert.equal(workshopExpenseError(draft),'');
  assert.match(workshopExpenseError({...draft,amount:'0'}),/importe/);
  assert.match(workshopExpenseError({...draft,choice:''}),/presupuesto/);
  assert.match(workshopExpenseError({...draft,choice:'extra'}),/cobrará/);
  assert.match(workshopExpenseError({...draft,credit:true,account:''}),/proveedor/);
  assert.equal(workshopExpenseError({...draft,credit:true,supplier:'Repuestos',account:''}),'');
  assert.match(workshopExpenseError({...draft,credit:true,supplier:'Repuestos',deposit:'100'}),/abono/);
  assert.match(workshopExpenseError({...draft,credit:true,supplier:'Repuestos',deposit:'30',account:''}),/cuenta/);
  assert.match(workshopExpenseError({...draft,account:' '}),/cuenta/);
});
test('the result counts sales once and still reveals every unassigned or overspent dollar',()=>{
  const line={index:0,description:'Llantas',kind:'Material',quantity:4,price:560,planned:400,actual:450,costs:[]};
  const result=workResult([job({actual:450,lines:[line],supplierPending:50}),job({orderId:'OT-2',quoteStatus:'Borrador',price:100}),
    job({orderId:'OT-3',internal:true,price:0,actual:58,outside:[{amount:58,group:'review'} as BudgetCost]})]);
  assert.deepEqual({...result,over:result.over.map(row=>row.orderId)},
    {jobs:1,price:900,planned:600,spent:450,pending:0,owed:50,profit:450,review:58,reviewCount:1,over:['OT-1']});
});
test('the profit never counts money the budget still foresees, and a delivered job foresees nothing',()=>{
  const part=(index:number,planned:number|null,actual:number,kind='Material')=>({index,description:'x',kind,quantity:1,price:1,planned,actual,costs:[]});
  const open=job({price:1210,margin:1210,lines:[part(0,400,0),part(1,500,0)]});
  assert.equal(pendingSpend(open),900);assert.equal(estimatedProfit(open),310);
  assert.equal(workResult([open]).profit,310);
  // An overspent line costs its real amount and an undefined cost adds nothing invented.
  const over=job({price:1210,actual:480,margin:730,lines:[part(0,400,480),part(1,500,0),part(2,null,0)]});
  assert.equal(pendingSpend(over),500);assert.equal(estimatedProfit(over),230);
  assert.equal(pendingSpend({...over,status:'Entregado'}),0);assert.equal(estimatedProfit({...over,status:'Entregado'}),730);
  assert.equal(estimatedProfit(job({margin:null})),null);
});
test('a finished job announces the purchased parts that have no expense, never its own labour',()=>{
  const part=(kind:string,planned:number,actual:number)=>({index:0,description:'x',kind,quantity:1,price:1,planned,actual,costs:[]});
  const lines=[part('Material',400,0),part('Tercero',80,0),part('Trabajo',90,0),part('Material',50,10)];
  assert.equal(unregisteredSpend(job({status:'En proceso',lines})),0);
  assert.equal(unregisteredSpend(job({status:'Control de calidad',lines})),480);
  assert.equal(unregisteredSpend(job({status:'Entregado',lines})),480);
  assert.equal(unregisteredSpend(job({status:'Entregado',internal:true,lines})),0);
});

test('the real spend is compared with the budget in words, and only a closed job calls the rest a saving',()=>{
  assert.deepEqual(spendGap(400,520,false),{kind:'over',amount:120});
  assert.deepEqual(spendGap(400,520,true),{kind:'over',amount:120});
  assert.deepEqual(spendGap(400,400,false),{kind:'equal',amount:0});
  // Half way through the job the rest may still be spent; once delivered it was not needed.
  assert.deepEqual(spendGap(400,350,false),{kind:'left',amount:50});
  assert.deepEqual(spendGap(400,350,true),{kind:'saved',amount:50});
  assert.deepEqual(spendGap(null,20,false),{kind:'unplanned',amount:20});
  assert.deepEqual(spendGap(null,0,false),{kind:'none',amount:0});
  assert.deepEqual(spendGap(0.3,0.1+0.2,false),{kind:'equal',amount:0});
});

test('the account select always offers a cash box, a bank and a card terminal, grouped by type', () => {
  const groups=accountGroups(['Caja principal'],'Transferencia');
  assert.deepEqual(groups.map(group=>group.label),['Banco · transferencias','Efectivo · cajas','Tarjeta · POS']);
  assert.deepEqual(groups.flatMap(group=>group.accounts),['Cuenta bancaria','Caja principal','Tarjeta POS']);
  const named=accountGroups(['Banco Agrícola','Tarjeta BAC','Caja chica','Caja principal'],'Efectivo');
  assert.deepEqual(named.map(group=>[group.label,group.accounts]),[
    ['Efectivo · cajas',['Caja principal','Caja chica']],
    ['Banco · transferencias',['Banco Agrícola']],
    ['Tarjeta · POS',['Tarjeta BAC']]]);
});
