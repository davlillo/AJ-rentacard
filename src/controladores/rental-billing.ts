// What the rental list knows about the money of one reservation. The agreed total is a forecast
// made when the reservation is confirmed; only the issued billing documents are a real receivable.
// This module never adds money: it only reads the documents the server already issued and groups
// them by reservation, so the list can show "issued" only when a document actually exists.
export interface RentalBillingDocument {
  reservation_id?:string|null;amount:number|string;balance:number|string;issued_on?:string|null;
}
export interface RentalBillingTotals {
  issued:number;paid:number;outstanding:number;documents:number;lastIssuedOn:string|null;
}
export type RentalAmountState='issued'|'agreed'|'period'|'unknown';
export interface RentalAmountReading {
  state:RentalAmountState;amount:number|null;agreed:number|null;issued:number|null;outstanding:number|null;
}

const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const number=(value:number|string|undefined|null)=>{
  const parsed=Number(value);return Number.isFinite(parsed)?parsed:0;
};

export function rentalBillingByReservation(documents:RentalBillingDocument[]):Record<string,RentalBillingTotals>{
  const totals:Record<string,RentalBillingTotals>={};
  for(const document of documents){
    if(!document.reservation_id)continue;
    const current=totals[document.reservation_id]??{issued:0,paid:0,outstanding:0,documents:0,lastIssuedOn:null};
    const amount=number(document.amount),balance=number(document.balance);
    current.issued=round(current.issued+amount);
    current.outstanding=round(current.outstanding+balance);
    current.paid=round(current.paid+(amount-balance));
    current.documents+=1;
    const issuedOn=typeof document.issued_on==='string'?document.issued_on.slice(0,10):'';
    if(/^\d{4}-\d{2}-\d{2}$/.test(issuedOn)&&(!current.lastIssuedOn||issuedOn>current.lastIssuedOn))current.lastIssuedOn=issuedOn;
    totals[document.reservation_id]=current;
  }
  return totals;
}

// The primary amount of the row is issued money whenever an issued document exists. Without one,
// the agreed total is shown only as what it is: the agreed price, not a receivable. The payment
// status is only used to say whether a document exists when the user cannot read amounts.
export function rentalAmountReading(input:{
  agreed:number|null|undefined;openEnded:boolean;billing?:RentalBillingTotals|null;
  financialAccess:boolean;paymentStatus?:string|null;
}):RentalAmountReading{
  const agreed=input.agreed==null||!Number.isFinite(Number(input.agreed))?null:round(Number(input.agreed));
  const billing=input.billing??null;
  if(input.financialAccess&&billing&&billing.documents>0){
    return {state:'issued',amount:billing.issued,agreed,issued:billing.issued,outstanding:billing.outstanding};
  }
  if(input.openEnded)return {state:'period',amount:null,agreed,issued:null,outstanding:null};
  if(agreed==null)return {state:'unknown',amount:null,agreed,issued:null,outstanding:null};
  return {state:'agreed',amount:agreed,agreed,issued:null,outstanding:null};
}
