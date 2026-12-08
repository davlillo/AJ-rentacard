// The workshop list must show the whole history, not only the open jobs. The folio
// status is the only source of truth: delivered jobs are never deleted or filtered by
// the data layer, they are just not part of the "active" tab.
export type WorkshopListFilter='active'|'ready'|'delivered'|'all';

export interface WorkshopListOrder {
  id:string;status:string;
  occurredAt?:string;occurred_at?:string;createdAt?:string;created_at?:string;
}

export const workshopListFilters:{key:WorkshopListFilter;label:string}[]=[
  {key:'active',label:'Activos'},
  {key:'ready',label:'Listos para entregar'},
  {key:'delivered',label:'Entregados'},
  {key:'all',label:'Todos'},
];

export function workshopListFilter(status:string):Exclude<WorkshopListFilter,'all'>{
  if(status==='Entregado')return 'delivered';
  if(status==='Control de calidad')return 'ready';
  return 'active';
}

const newestFirst=<T extends WorkshopListOrder>(left:T,right:T):number=>{
  const leftAt=left.occurredAt??left.occurred_at??left.createdAt??left.created_at??'';
  const rightAt=right.occurredAt??right.occurred_at??right.createdAt??right.created_at??'';
  return rightAt.localeCompare(leftAt)||right.id.localeCompare(left.id);
};

// "Activos" keeps the jobs that still need workshop work (including one waiting for
// its reception). "Listos para entregar" is the persisted work-completion stage.
export function workshopListOrders<T extends WorkshopListOrder>(orders:readonly T[],filter:WorkshopListFilter):T[]{
  return orders.filter(order=>filter==='all'||workshopListFilter(order.status)===filter)
    .slice().sort(newestFirst);
}

export function workshopListCounts(orders:readonly WorkshopListOrder[]):Record<WorkshopListFilter,number>{
  return{active:workshopListOrders(orders,'active').length,ready:workshopListOrders(orders,'ready').length,
    delivered:workshopListOrders(orders,'delivered').length,all:orders.length};
}
