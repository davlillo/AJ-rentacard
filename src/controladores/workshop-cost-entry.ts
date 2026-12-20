import type {CaseExpense} from '../lib/supabase/cases';
import type {WorkshopCost} from '../lib/supabase/workshop';

// Exact cents for any amount coming from a form, a payload or the database.
export function amountCents(value:number|string):number|null{
  if(typeof value==='number'){
    if(!Number.isFinite(value))return null;
    const total=Math.round(value*100);return Number.isSafeInteger(total)?total:null;
  }
  const raw=value.trim();
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw))return null;
  const total=Math.round(Number(raw)*100);return Number.isSafeInteger(total)?total:null;
}

export interface SupplierCreditLine{
  costId:string;description:string;supplier:string;amount:number;paid:number;pending:number;
}

// Supplier credit of one job, kept apart from the customer receivable. It is
// money the shop still owes its suppliers, never money the customer owes.
export function supplierCredit(costs:WorkshopCost[]|undefined,expenses:CaseExpense[]|undefined,
  orderId:string|undefined):{known:boolean;pending:number;lines:SupplierCreditLine[]}{
  const empty={known:false,pending:0,lines:[] as SupplierCreditLine[]};
  if(!orderId||!Array.isArray(costs)||!Array.isArray(expenses))return empty;
  const lines:SupplierCreditLine[]=[];
  for(const cost of costs){
    if(cost.order_id!==orderId||cost.kind!=='Compra directa')continue;
    const amount=amountCents(cost.amount);
    if(amount===null)return empty;
    const paid=expenses.filter(expense=>expense.direct_purchase_cost_id===cost.id)
      .reduce((sum,expense)=>sum+(amountCents(expense.amount)??0),0);
    lines.push({costId:cost.id,description:cost.description,supplier:cost.supplier,amount,paid,pending:amount-paid});
  }
  return {known:true,pending:lines.reduce((sum,line)=>sum+Math.max(line.pending,0),0),lines};
}
