// The delivery review speaks to the operator: no internal identifiers, no raw timestamps.
// Every label comes from the records the folio already shows.

import {money} from './finanzas';
import {rentalDateTime} from './rental-workflow';

export interface DeliveryCost{id:string;description:string;amount:number;disposition:string;}

// The pending revision is named by its folio, the same way the budget list names it.
export function deliveryPendingVersion(pendingEstimate:string|null|undefined,labels:Record<string,string>):string{
  if(!pendingEstimate)return 'Ninguna';
  return labels[pendingEstimate]??'Versión sin número visible';
}

export type DeliveryPendingKind='decision'|'issuance'|null;
export interface DeliveryPendingEstimate {
  kind:DeliveryPendingKind;label:string;action:'approval'|'collections'|null;
}

// `pendingEstimate` is either the id of the latest draft (the client must decide) or a
// server-written label when the approved scope is not issued yet. A superseded draft
// never reaches this field: the server takes the latest revision. Never resolve the
// label as if it were an id.
export function deliveryPendingEstimate(
  pendingEstimate:string|null|undefined,labels:Record<string,string>,unbilled=false,
):DeliveryPendingEstimate{
  if(!pendingEstimate)return{kind:null,label:'Ninguna',action:null};
  if(unbilled)return{kind:'issuance',label:pendingEstimate,action:'collections'};
  const label=labels[pendingEstimate];
  if(label)return{kind:'decision',label,action:'approval'};
  const isId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pendingEstimate);
  return isId?{kind:'decision',label:'Versión sin número visible',action:'approval'}
    :{kind:'issuance',label:pendingEstimate,action:'collections'};
}

// A cost without disposition is identified by what it is, never by its internal id.
export function deliveryPendingCost(cost:DeliveryCost):string{
  return `${cost.description} · ${money(cost.amount)}`;
}

// The act keeps its facts and shows them in the local calendar of the business.
export function deliveryActaMoment(createdAt:string|undefined|null):string{
  if(!createdAt)return 'Fecha por revisar';
  return rentalDateTime(createdAt);
}
