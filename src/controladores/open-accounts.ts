import type {BudgetExecution} from '../lib/supabase/budget-execution';
import type {Receivable} from '../lib/supabase/billing';
import type {UnissuedRental} from '../lib/supabase/open-accounts';
import type {WorkOrder} from '../types';

const cents=(value:number):number=>Math.round(Number(value)*100);
export interface CustomerAccount {issued:number;unissued:number;overdue:number;owed:number;}
const EMPTY:CustomerAccount={issued:0,unissued:0,overdue:0,owed:0};

// What each customer owes: the balance already issued plus the agreed work and rentals nobody issued yet.
// It is the same sum the Cobros cards show, so a customer never owes two different amounts.
export function customerAccounts(documents:readonly Receivable[],jobs:readonly BudgetExecution[],rentals:readonly UnissuedRental[],
  orders:readonly Pick<WorkOrder,'id'|'customerId'>[]):Map<string,CustomerAccount>{
  const customerOf=new Map(orders.map(order=>[order.id,order.customerId]));
  const parts:[string|null|undefined,Partial<CustomerAccount>][]=[
    ...documents.map(row=>[row.current_customer_id,{issued:row.balance,overdue:row.days_overdue>0?row.balance:0}] as [string,Partial<CustomerAccount>]),
    ...jobs.map(row=>[customerOf.get(row.orderId),{unissued:row.unbilled}] as [string|null|undefined,Partial<CustomerAccount>]),
    ...rentals.map(row=>[row.customerId,{unissued:row.amount}] as [string,Partial<CustomerAccount>])];
  return parts.reduce((accounts,[customer,part])=>{
    if(!customer)return accounts;
    const current=accounts.get(customer)??EMPTY;
    const issued=cents(current.issued)+cents(part.issued??0),unissued=cents(current.unissued)+cents(part.unissued??0);
    return accounts.set(customer,{issued:issued/100,unissued:unissued/100,overdue:(cents(current.overdue)+cents(part.overdue??0))/100,owed:(issued+unissued)/100});
  },new Map<string,CustomerAccount>());
}
// The operations that still owe money, issued or only agreed: the list a collector works with.
export function owingOperations(documents:readonly Pick<Receivable,'order_id'|'reservation_id'|'balance'>[],jobs:readonly Pick<BudgetExecution,'orderId'|'unbilled'>[],
  rentals:readonly Pick<UnissuedRental,'reservationId'|'amount'>[]):Set<string>{
  return new Set([...documents.filter(row=>cents(row.balance)>0).map(row=>row.reservation_id??row.order_id),...jobs.filter(row=>cents(row.unbilled)>0).map(row=>row.orderId),
    ...rentals.filter(row=>cents(row.amount)>0).map(row=>row.reservationId)].filter((id):id is string=>!!id));
}
export const accountOf=(accounts:Map<string,CustomerAccount>,customerId:string):CustomerAccount=>accounts.get(customerId)??EMPTY;
export function unissuedTotal(jobs:readonly Pick<BudgetExecution,'unbilled'>[],rentals:readonly Pick<UnissuedRental,'amount'>[]):number{
  return [...jobs.map(row=>row.unbilled),...rentals.map(row=>row.amount)].reduce((sum,value)=>sum+cents(value),0)/100;
}
