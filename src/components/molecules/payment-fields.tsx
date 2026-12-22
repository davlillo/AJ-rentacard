'use client';
import {useState} from 'react';
import {CREDIT_METHOD,MONEY_METHODS,accountGroups,cashBoxMismatch} from '@/controladores/payment-methods';
import type {PaymentChoice} from '@/hooks/use-payment';

const OTHER='__other__';
export function MethodSelect({value,onChange,credit=false,label='Medio de pago'}:{
  value:string;onChange:(method:string)=>void;credit?:boolean;label?:string;
}){
  return <label className="form-field"><span>{label}</span><select aria-label={label} name="method" required value={value}
    onChange={event=>onChange(event.target.value)}>
    {MONEY_METHODS.map(method=><option key={method}>{method}</option>)}
    {credit&&<option value={CREDIT_METHOD}>Crédito (se paga después)</option>}</select></label>;
}
export function AccountSelect({value,accounts,onChange,label='Cuenta o caja',method}:{
  value:string;accounts:string[];onChange:(account:string)=>void;label?:string;method?:string;
}){
  const [typing,setTyping]=useState(false);
  return <div className="form-field"><label className="form-field"><span>{label}</span><select aria-label={label} required={!typing}
    value={typing?OTHER:value} onChange={event=>{const other=event.target.value===OTHER;setTyping(other);onChange(other?'':event.target.value);}}>
    <option value="" disabled>Elegir cuenta</option>
    {accountGroups(accounts,method).map(group=><optgroup key={group.label} label={group.label}>
      {group.accounts.map(account=><option key={account}>{account}</option>)}</optgroup>)}
    <option value={OTHER}>Otra cuenta…</option></select></label>
    {typing&&<input aria-label="Nombre de la cuenta nueva" placeholder="Nombre de la cuenta" required autoFocus maxLength={200}
      value={value} onChange={event=>onChange(event.target.value)}/>}</div>;
}
export function CashBoxNotice({method,account}:{method:string;account:string}){
  return cashBoxMismatch(method,account)?<p role="status" className="inline-note col-span-full">Una {method==='Tarjeta'?'operación con tarjeta':'transferencia'} no pasa por la caja de efectivo. Elija la cuenta del banco para que la caja cuadre.</p>:null;
}
export function PaymentFields({payment,credit=false,methodLabel,accountLabel}:{
  payment:PaymentChoice;credit?:boolean;methodLabel?:string;accountLabel?:string;
}){
  return <div className="form-grid"><MethodSelect value={payment.method} onChange={payment.setMethod} credit={credit} label={methodLabel}/>
    {payment.method!==CREDIT_METHOD&&<AccountSelect key={payment.method} value={payment.account} accounts={payment.accounts}
      onChange={payment.setAccount} label={accountLabel} method={payment.method}/>}<CashBoxNotice method={payment.method} account={payment.account}/></div>;
}
// For forms that read their values from FormData instead of keeping the choice in state.
export function NamedAccount({name,label,accounts,initial=''}:{name:string;label:string;accounts:string[];initial?:string}){
  const [value,setValue]=useState(initial);
  return <div><AccountSelect label={label} value={value} accounts={accounts} onChange={setValue}/><input type="hidden" name={name} value={value.trim()}/></div>;
}
