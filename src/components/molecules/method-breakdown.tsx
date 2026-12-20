'use client';
import {ArrowLeftRight,Banknote,CircleHelp,CreditCard,type LucideIcon} from 'lucide-react';
import {money} from '@/controladores/finanzas';
import type {MethodTotal} from '@/controladores/payment-methods';
import styles from './method-breakdown.module.css';

const icons:Record<string,LucideIcon>={Efectivo:Banknote,Transferencia:ArrowLeftRight,Tarjeta:CreditCard};
// One tile for each payment method. It is also the filter: pressing the active one shows all again.
export function MethodBreakdown({totals,selected='',onSelect,only,label='Por medio de pago'}:{
  totals:readonly MethodTotal[];selected?:string;onSelect:(method:string)=>void;only?:'income';label?:string;
}){
  if(!totals.length)return null;
  return <div className={styles.grid} role="group" aria-label={label}>{totals.map(total=>{const Icon=icons[total.method]??CircleHelp;const active=selected===total.method;
    return <button key={total.method} type="button" className={styles.tile} aria-pressed={active} onClick={()=>onSelect(active?'':total.method)}>
      <span className={styles.name}><Icon size={17} aria-hidden="true"/>{total.method}</span>
      {only?<strong>{money(total.income)}</strong>:<span className={styles.amounts}>
        <span><small>Entró</small><b data-flow="in">{money(total.income)}</b></span><span><small>Salió</small><b data-flow="out">{money(total.outgoing)}</b></span></span>}
    </button>;})}</div>;
}
