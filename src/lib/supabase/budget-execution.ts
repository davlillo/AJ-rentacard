import {moneyRpc} from './connected-money';

export type BudgetCostGroup='line'|'proposed'|'additional'|'business'|'review';
export interface BudgetCost {
  id:string;version:number;description:string;amount:number;date:string;method:string|null;account:string;
  supplier:string|null;owed:number;disposition:string;group:BudgetCostGroup;proposedPrice:number|null;
}
export interface BudgetLine {
  index:number;description:string;kind:string;quantity:number;price:number;planned:number|null;actual:number;costs:BudgetCost[];
}
export interface BudgetExecution {
  orderId:string;service:string;status:string;internal:boolean;vehicleId:string;
  quoteId:string|null;quoteFolio:number|null;revision:number|null;quoteStatus:'Borrador'|'Aprobado'|'Rechazado'|null;
  price:number|null;budgeted:number|null;costComplete:boolean;actual:number;outsideActual:number;
  supplierPending:number;billed:number;receivable:number;unbilled:number;margin:number|null;projectedMargin:number|null;
  lines:BudgetLine[];outside:BudgetCost[];
}
export type BudgetRelation=
  |{kind:'line';estimateId:string;lineIndex:number}
  |{kind:'extra';price:string}
  |{kind:'business'|'review'};

export interface WorkshopExpensePayload {
  orderId:string;concept:string;category:string;amount:string;date:string;method:string;account:string;
  support:string;supplier?:string;reason?:string;relation:BudgetRelation;
  deposit?:{amount:string;method:string;account:string};
}
export async function loadBudgetExecution(orderId:string):Promise<BudgetExecution|null>{
  return (await moneyRpc<BudgetExecution[]>('budget_execution',{order_id:orderId}))[0]??null;
}
export function loadBudgetExecutions():Promise<BudgetExecution[]>{return moneyRpc('budget_execution',{order_id:null});}
export function recordWorkshopExpense(payload:WorkshopExpensePayload,key:string):Promise<unknown>{
  return moneyRpc('record_workshop_expense',{payload,idempotency_key:key});
}
export function assignBudgetCost(payload:{costId:string;expectedVersion:number;relation:BudgetRelation;reason?:string},key:string):Promise<unknown>{
  return moneyRpc('assign_budget_cost',{payload,idempotency_key:key});
}
