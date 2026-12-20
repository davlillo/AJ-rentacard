import {customerAccounts,type CustomerAccount} from '../../controladores/open-accounts';
import type {WorkOrder} from '../../types';
import {billingRpc,localToday,type Receivable} from './billing';
import {loadBudgetExecutions} from './budget-execution';

export interface UnissuedRental {
  reservationId:string;folio:number|null;customerId:string;customer:string;plate:string|null;state:string;
  // The vehicle already left: that money should have been charged by now.
  handedOver:boolean;agreed:number;issued:number;amount:number;
}
export function loadUnissuedRentals():Promise<UnissuedRental[]>{
  return billingRpc('unissued_rentals',{});
}
export async function loadCustomerAccounts(orders:readonly Pick<WorkOrder,'id'|'customerId'>[]):Promise<Map<string,CustomerAccount>>{
  const [documents,jobs,rentals]=await Promise.all([billingRpc<Receivable[]>('receivables_at',{cutoff:localToday()}),loadBudgetExecutions(),loadUnissuedRentals()]);
  return customerAccounts(documents,jobs,rentals,orders);
}
