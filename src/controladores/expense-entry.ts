import type {BudgetCost,BudgetExecution,BudgetLine,BudgetRelation} from '../lib/supabase/budget-execution';
import {cents} from './linked-money';

export type ExpenseDestination='workshop'|'vehicle'|'reservation'|'administration'|'rental'|'';
export interface ExpenseTarget {destination:ExpenseDestination;orderId:string;vehicleId:string;reservationId:string;line:number|null;}
// `line:N` keeps the choice of one budget line; the rest are the ways an unforeseen expense ends.
export type RelationChoice=`line:${number}`|'extra'|'business'|'review';
export type LineState='free'|'partial'|'spent'|'over'|'unplanned';
export interface LineProgress {state:LineState;left:number|null;percent:number;}

export const lineTargetId=(orderId:string,line:number):string=>`line:${line}:${orderId}`;

export function expenseTarget(id?:string):ExpenseTarget{
  const empty:ExpenseTarget={destination:'',orderId:'',vehicleId:'',reservationId:'',line:null};
  if(!id)return empty;
  if(id.startsWith('vehicle:'))return {...empty,destination:'vehicle',vehicleId:id.slice(8)};
  if(id.startsWith('reservation:'))return {...empty,destination:'reservation',reservationId:id.slice(12)};
  const line=/^line:(\d+):(.+)$/.exec(id);
  return line?{...empty,destination:'workshop',orderId:line[2],line:Number(line[1])}:{...empty,destination:'workshop',orderId:id};
}

const asCents=(value:number):number=>Math.round(Number(value)*100);
// Planned against spent of one budget line. A line without a planned cost never looks finished.
export function lineProgress(line:Pick<BudgetLine,'planned'|'actual'>):LineProgress{
  const actual=asCents(line.actual);
  if(line.planned===null||asCents(line.planned)===0)return {state:actual?'unplanned':'free',left:null,percent:actual?100:0};
  const planned=asCents(line.planned);const left=planned-actual;
  return {state:left<0?'over':left===0?'spent':actual>0?'partial':'free',left:left/100,
    percent:Math.min(100,Math.round(actual/planned*100))};
}

export function choiceOf(cost:Pick<BudgetCost,'group'>,line:number|null):RelationChoice|''{
  return line!==null?`line:${line}`:cost.group==='business'||cost.group==='review'?cost.group:cost.group==='proposed'?'extra':'';
}

export function budgetRelation(choice:RelationChoice,budget:BudgetExecution|null,price:string):BudgetRelation{
  if(choice==='extra')return {kind:'extra',price:price.trim()};
  if(choice==='business'||choice==='review')return {kind:choice};
  if(!budget?.quoteId)return {kind:'review'};
  return {kind:'line',estimateId:budget.quoteId,lineIndex:Number(choice.slice(5))};
}

export interface WorkshopExpenseDraft {
  choice:RelationChoice|'';price:string;amount:string;credit:boolean;supplier:string;deposit:string;account:string;
}
// One message at a time, in the order the form is read. Empty means it can be saved.
export function workshopExpenseError(draft:WorkshopExpenseDraft):string{
  const amount=cents(draft.amount);
  if(!amount)return 'Escriba un importe mayor que cero, con un máximo de dos decimales.';
  if(!draft.choice)return 'Elija a qué parte del presupuesto corresponde el gasto.';
  if(draft.choice==='extra'&&!cents(draft.price))return 'Indique cuánto le cobrará al cliente por este adicional.';
  if(draft.credit&&!draft.supplier.trim())return 'Indique a qué proveedor se le debe esta compra.';
  const deposit=draft.credit&&draft.deposit.trim()?cents(draft.deposit):0;
  if(deposit===null||(draft.deposit.trim()&&draft.credit&&!deposit)||deposit>=amount)return 'El abono debe ser mayor que cero y menor que el total de la compra.';
  if((!draft.credit||deposit>0)&&!draft.account.trim())return 'Elija de qué cuenta o caja salió el dinero.';
  return '';
}

export interface SpendGap {kind:'over'|'equal'|'left'|'saved'|'unplanned'|'none';amount:number;}
// The budget says one amount and the job ends up costing another: this names the difference. Money not
// spent yet is only a saving once the job was delivered.
export function spendGap(planned:number|null,actual:number,delivered:boolean):SpendGap{
  const spent=asCents(actual);
  if(planned===null)return spent?{kind:'unplanned',amount:spent/100}:{kind:'none',amount:0};
  const gap=spent-asCents(planned);
  return gap===0?{kind:'equal',amount:0}:{kind:gap>0?'over':delivered?'saved':'left',amount:Math.abs(gap)/100};
}

// What the budget still foresees and nobody has registered. A delivered job foresees nothing more.
export function pendingSpend(row:BudgetExecution):number{
  if(row.status==='Entregado')return 0;
  return row.lines.reduce((total,line)=>total+Math.max(0,asCents(line.planned??0)-asCents(line.actual)),0)/100;
}
// The profit shown to the owner never counts money the budget already says will be spent.
export function estimatedProfit(row:BudgetExecution):number|null{
  return row.margin===null?null:(asCents(row.margin)-asCents(pendingSpend(row)))/100;
}
const FINISHED=['Control de calidad','Entregado'];const PURCHASED=['Material','Tercero'];
// A finished job whose purchased part has no expense at all: the purchase was most likely never written
// down. Own labour is left out because it is normally paid as salaries, not job by job.
export function unregisteredSpend(row:BudgetExecution):number{
  if(row.internal||!FINISHED.includes(row.status))return 0;
  return row.lines.filter(line=>PURCHASED.includes(line.kind)&&asCents(line.actual)===0)
    .reduce((total,line)=>total+asCents(line.planned??0),0)/100;
}

export interface WorkResult {jobs:number;price:number;planned:number;spent:number;pending:number;owed:number;profit:number;review:number;reviewCount:number;over:BudgetExecution[];}
// Customer jobs are sales; internal maintenance is only a cost. Both add up every recorded expense.
export function workResult(rows:readonly BudgetExecution[]):WorkResult{
  const sales=rows.filter(row=>!row.internal&&row.quoteStatus==='Aprobado');
  const sum=(list:readonly BudgetExecution[],pick:(row:BudgetExecution)=>number|null):number=>
    list.reduce((total,row)=>total+asCents(pick(row)??0),0)/100;
  const review=rows.flatMap(row=>row.outside.filter(cost=>cost.group==='review'));
  return {jobs:sales.length,price:sum(sales,row=>row.price),planned:sum(sales,row=>row.budgeted),spent:sum(sales,row=>row.actual),
    pending:sum(sales,pendingSpend),owed:sum(rows,row=>row.supplierPending),
    profit:sum(sales,row=>(row.price??0)-row.actual-pendingSpend(row)),
    review:review.reduce((total,cost)=>total+asCents(cost.amount),0)/100,reviewCount:review.length,
    over:rows.filter(row=>row.lines.some(line=>lineProgress(line).state==='over'))};
}
