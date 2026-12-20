'use client';
import Link from 'next/link';
import {Button} from '@/components/ui/button';
import {money} from '@/controladores/finanzas';
import {diaryHref} from '@/controladores/linked-money';
import {costsForOrder} from '@/controladores/budget-cost-origins';
import {orderHref,type CaseFile} from '@/lib/supabase/cases';
import type {WorkshopCost} from '@/lib/supabase/workshop';
import styles from './money-workspace.module.css';

// Only what still has to be decided is listed: a cost already tied to a line is counted, not repeated.
export function BudgetCostOrigins({file,orderId,onAdd,selected=[]}:{file:CaseFile;orderId:string;onAdd?:(cost:WorkshopCost)=>void;selected?:string[]}){
  const costs=costsForOrder(file.costs??[],orderId);
  const isBound=(cost:WorkshopCost)=>!!file.allocations?.some(a=>a.cost_id===cost.id);
  const loose=costs.filter(cost=>!isBound(cost)),bound=costs.length-loose.length;
  if(!loose.length)return null;
  return <section className={styles.inbox} aria-label="Costos ya registrados del trabajo">
    <header><div><h3>Gastos que no están en el presupuesto</h3><p>Inclúyalos si el cliente los va a pagar. No se registra otro gasto ni otro pago.
      {bound>0&&` Los otros ${bound} ya están relacionados.`}</p></div><Link className={styles.sourceLink} href={orderHref(orderId)+'&seccion=Costos'}>Ver gastos del trabajo →</Link></header>
    <div className={styles.inboxList}>{loose.map(cost=>{const source=cost.expense_id??cost.linked_expense_id;const picked=selected.includes(cost.id);
      return <div key={cost.id}><div><strong>{cost.description}</strong><small>{cost.occurred_at}{cost.disposition==='Absorbido'?' · Lo asume el negocio':''}</small>
        {source&&<Link className={styles.sourceLink} href={diaryHref(orderId,'expense:'+source,cost.occurred_at)}>Ver en el diario →</Link>}</div>
        <span>{money(cost.amount)}</span>{onAdd&&<Button type="button" variant="outline" disabled={picked} onClick={()=>onAdd(cost)}>{picked?'Incluido':'Incluir en el presupuesto'}</Button>}</div>;
    })}</div>
  </section>;
}
