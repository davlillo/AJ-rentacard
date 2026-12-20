'use client';
import Link from 'next/link';
import {ArrowRight} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {Button} from '@/components/ui/button';
import {money} from '@/controladores/finanzas';
import {rentalLabel,workLabel} from '@/controladores/linked-money';
import {unregisteredSpend,workResult} from '@/controladores/expense-entry';
import {loadBudgetExecutions,type BudgetExecution} from '@/lib/supabase/budget-execution';
import {loadUnissuedRentals,type UnissuedRental} from '@/lib/supabase/open-accounts';
import {orderHref,rentalHref} from '@/lib/supabase/cases';
import styles from './dashboard-work-result.module.css';

const VISIBLE=3;
const workHref=(id:string):string=>orderHref(id)+'&seccion=Trabajo';
// Profit is the agreed price minus every recorded expense of the job, paid or still owed. The cash
// panel answers another question: how much money moved. Both stay apart on purpose.
export interface WorkReading {value?:{jobs:BudgetExecution[];rentals:UnissuedRental[]};error:boolean;retry:()=>void;}
export const loadWorkResult=async():Promise<NonNullable<WorkReading['value']>>=>{const [jobs,rentals]=await Promise.all([loadBudgetExecutions(),loadUnissuedRentals()]);return {jobs,rentals};};
export function DashboardWorkResult({reading}:{reading:WorkReading}){
  const {data}=useBusiness();
  if(!reading.value)return reading.error?<section className={styles.panel}><p role="alert" className="form-error">No se pudo consultar la ganancia de los trabajos. <Button variant="outline" size="sm" onClick={reading.retry}>Reintentar</Button></p></section>
    :<section className={styles.panel} aria-busy="true"><p role="status" className={styles.loading}>Calculando la ganancia de los trabajos…</p></section>;
  const {jobs,rentals}=reading.value;const result=workResult(jobs);
  const pending=jobs.filter(row=>row.outside.some(cost=>cost.group==='review'));const loss=result.profit<0;
  const label=(id:string):string=>data.orders.some(order=>order.id===id)?workLabel(data,id):rentalLabel(data,id);
  const warnings=[
    ...jobs.filter(row=>row.unbilled>0).map(row=>({id:row.orderId,kind:'Aprobado sin cobrar al cliente',amount:row.unbilled,href:orderHref(row.orderId)+'&seccion=Cobros'})),
    // A reservation still waiting for its departure is not late money; a vehicle already handed over is.
    ...rentals.filter(row=>row.handedOver).map(row=>({id:row.reservationId,kind:'Alquiler sin cobrar al cliente',amount:row.amount,href:rentalHref(row.reservationId)})),
    ...pending.map(row=>({id:row.orderId,kind:'Gasto sin relacionar',amount:row.outside.filter(cost=>cost.group==='review').reduce((sum,cost)=>sum+cost.amount,0),href:workHref(row.orderId)})),
    ...jobs.map(row=>({id:row.orderId,kind:'Terminado, falta registrar el gasto',amount:unregisteredSpend(row),href:workHref(row.orderId)})).filter(row=>row.amount>0),
    ...result.over.map(row=>({id:row.orderId,kind:'Se gastó más de lo previsto',amount:row.lines.reduce((sum,line)=>sum+Math.max(0,line.actual-(line.planned??line.actual)),0),href:workHref(row.orderId)})),
    ...jobs.filter(row=>row.supplierPending>0).map(row=>({id:row.orderId,kind:'Por pagar al proveedor',amount:row.supplierPending,href:workHref(row.orderId)})),
  ];
  return <section className={styles.panel} aria-labelledby="work-result-heading">
    <div className={styles.money}>
      <header><h2 id="work-result-heading">Ganancia estimada del taller</h2><p>{result.jobs===1?'1 trabajo aprobado':`${result.jobs} trabajos aprobados`}</p></header>
      <p className={styles.profit} data-result={loss?'loss':'profit'}><strong>{money(result.profit)}</strong>{result.price>0&&!loss&&<span>{Math.round(result.profit/result.price*100)} de cada $100 acordados</span>}{loss&&<span>Los gastos superan el precio acordado</span>}</p>
      <div className={styles.bar} aria-hidden="true">{(['spent','pending','profit'] as const).map(key=>result[key]>0&&<i key={key} data-part={key} style={{flexGrow:result[key]}}/>)}</div>
      <dl className={styles.parts}>
        <div><dt>Precio acordado</dt><dd>{money(result.price)}</dd></div>
        <div data-part="spent"><dt>Ya gastado</dt><dd>{money(result.spent)}</dd></div>
        <div data-part="pending"><dt>Falta gastar</dt><dd>{money(result.pending)}</dd></div>
        <div data-part="profit"><dt>Le queda</dt><dd>{money(result.profit)}</dd></div>
      </dl>
    </div>
    {warnings.length>0&&<div className={styles.warnings}><h3>Dinero por revisar <b>{warnings.length}</b></h3><ul>{warnings.slice(0,VISIBLE).map(item=>
      <li key={item.kind+item.id}><Link href={item.href}><span><strong>{item.kind}</strong><small>{label(item.id)}</small></span><b>{money(item.amount)}</b><ArrowRight size={15} aria-hidden="true"/></Link></li>)}</ul>
      {warnings.length>VISIBLE&&<details><summary>Ver {warnings.length-VISIBLE} más</summary><ul>{warnings.slice(VISIBLE).map(item=>
        <li key={item.kind+item.id}><Link href={item.href}><span><strong>{item.kind}</strong><small>{label(item.id)}</small></span><b>{money(item.amount)}</b><ArrowRight size={15} aria-hidden="true"/></Link></li>)}</ul></details>}</div>}
  </section>;
}
