'use client';
import {useState} from 'react';
import Link from 'next/link';
import {useBusiness} from '@/hooks/use-business';
import {shortDay} from '@/controladores/document-concept';
import {MethodBreakdown} from '@/components/molecules/method-breakdown';
import {money} from '@/controladores/finanzas';
import {folio} from '@/controladores/folios';
import {methodName,methodTotals} from '@/controladores/payment-methods';
import {diaryHref,paymentAvailable} from '@/controladores/linked-money';
import {localToday,type CustomerPayment,type PaymentApplication,type PaymentRefund} from '@/lib/supabase/billing';
import styles from './received-by-method.module.css';

const VISIBLE=8;
// Where the collected money came from: real receipts only, never an issued amount.
export function ReceivedByMethod({payments,applications,refunds}:{payments:CustomerPayment[];applications:PaymentApplication[];refunds:PaymentRefund[]}){
  const {data}=useBusiness();const [period,setPeriod]=useState<'month'|'all'>('month');const [method,setMethod]=useState('');const [all,setAll]=useState(false);
  const month=localToday().slice(0,7);const inPeriod=payments.filter(payment=>period==='all'||payment.paid_on.startsWith(month));
  const totals=methodTotals(inPeriod.map(payment=>({method:payment.method,inflow:Number(payment.amount),outflow:0})));
  const rows=inPeriod.filter(payment=>!method||methodName(payment.method)===method).sort((a,b)=>b.paid_on.localeCompare(a.paid_on)||(b.folio_number??0)-(a.folio_number??0));
  return <section className={styles.panel} aria-labelledby="received-heading">
    <header><div><h2 id="received-heading">Dinero recibido</h2><strong>{money(totals.reduce((sum,total)=>sum+Math.round(total.income*100),0)/100)}</strong></div>
      <select aria-label="Período de los cobros recibidos" value={period} onChange={event=>{setPeriod(event.target.value as 'month'|'all');setMethod('');}}>
        <option value="month">Este mes</option><option value="all">Desde el inicio</option></select></header>
    {totals.length?<MethodBreakdown totals={totals} selected={method} onSelect={setMethod} only="income" label="Cobros por medio de pago"/>:<p className={styles.empty}>Sin cobros registrados en este período.</p>}
    {method&&<ul className={styles.rows}>{rows.slice(0,all?undefined:VISIBLE).map(payment=>{const free=paymentAvailable(payment,applications,refunds);
      return <li key={payment.id}><Link href={diaryHref(undefined,'receipt:'+payment.id,payment.paid_on)}><span><strong>{data.customers.find(customer=>customer.id===payment.customer_id)?.name??'Cliente'}</strong>
        <small>{folio('REC',payment.folio_number)} · {shortDay(payment.paid_on)} · {payment.account}</small></span>
        <span className={styles.amount}><b>{money(payment.amount)}</b>{free>0&&<small>Sin aplicar {money(free)}</small>}</span></Link></li>;})}
      {!all&&rows.length>VISIBLE&&<li><button type="button" className="text-link" onClick={()=>setAll(true)}>Ver los {rows.length} cobros</button></li>}</ul>}
  </section>;
}
