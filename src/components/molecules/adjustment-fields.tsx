'use client';
import {useState} from 'react';
import {MONEY_METHODS} from '@/controladores/payment-methods';
import {NamedAccount} from '@/components/molecules/payment-fields';

export interface AdjustableReceipt {id:string;label:string;}
// Using a receipt, giving money back and lowering a debt ask for different things. Only the fields
// of the chosen action are shown, and money never leaves without the account it left from.
export function AdjustmentFields({receipts,accounts}:{receipts:AdjustableReceipt[];accounts:string[]}){
  const [command,setCommand]=useState('apply');
  return <><label className="form-field"><span>¿Qué necesita hacer?</span>
      <select aria-label="¿Qué necesita hacer?" name="command" value={command} onChange={event=>setCommand(event.target.value)}>
        <option value="apply">Usar un cobro ya recibido</option><option value="refund">Devolver dinero al cliente</option>
        <option value="credit">Rebajar lo que debe (nota de crédito)</option></select></label>
    {command!=='credit'&&<label className="form-field"><span>Cobro recibido</span>
      <select aria-label="Cobro recibido" name="paymentId" required defaultValue=""><option value="" disabled>Elegir cobro</option>
        {receipts.map(receipt=><option key={receipt.id} value={receipt.id}>{receipt.label}</option>)}</select></label>}
    {command==='refund'&&<><label className="form-field"><span>¿Cómo se devolvió?</span>
      <select aria-label="¿Cómo se devolvió?" name="refundMethod">{MONEY_METHODS.map(method=><option key={method}>{method}</option>)}</select></label>
      <NamedAccount name="refundAccount" label="¿De qué cuenta sale el dinero?" accounts={accounts}/></>}</>;
}
