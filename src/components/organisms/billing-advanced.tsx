'use client';
import {AdjustmentFields} from '@/components/molecules/adjustment-fields';
import {applicationLabel,documentConcept,dueLabel,shortDay} from '@/controladores/document-concept';
import {NamedAccount} from '@/components/molecules/payment-fields';
import {MONEY_METHODS,knownAccounts} from '@/controladores/payment-methods';
import {useEffect,useRef,useState} from 'react';
import {useBusiness} from '@/hooks/use-business';
import {Button} from '@/components/ui/button';
import {money} from '@/controladores/finanzas';
import {billingCommand,loadBilling,localToday,type BillingCommand,type Receivable,type CustomerPayment,type PaymentApplication,type PaymentRefund} from '@/lib/supabase/billing';
import {loadCalendar,type Reservation} from '@/lib/supabase/reservations';
import {PaymentImportPanel} from '@/components/organisms/payment-import';
import {GroupedDocumentForm,GroupedDocumentActions} from '@/components/organisms/grouped-billing';
import {AdaptiveTable} from '@/components/organisms/adaptive-table';
import {Pagination,usePagination} from '@/components/organisms/pagination';
import {folio} from '@/controladores/folios';

export function AdvancedBilling({onChange}:{onChange?:()=>Promise<void>}){
  const {data,can,toast}=useBusiness();const [cutoff,setCutoff]=useState(localToday);const [documents,setDocuments]=useState<Receivable[]>([]);
  const [payments,setPayments]=useState<CustomerPayment[]>([]);const [applications,setApplications]=useState<PaymentApplication[]>([]);
  const [refunds,setRefunds]=useState<PaymentRefund[]>([]);const [bookings,setBookings]=useState<Reservation[]>([]);
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');const sending=useRef(false);const attempt=useRef<{body:string;key:string}|null>(null);
  const page=usePagination(documents,cutoff);
  async function reload(){const loaded=await loadBilling(cutoff);setDocuments(loaded.documents);setPayments(loaded.payments);setApplications(loaded.applications);setRefunds(loaded.refunds);if(can('orders.read'))setBookings((await loadCalendar()).reservations);await onChange?.();}
  useEffect(()=>{void reload().catch(error=>setError(error.message));},[cutoff]);
  async function submit(command:BillingCommand,payload:Record<string,unknown>,form?:HTMLFormElement){
    if(sending.current)return;sending.current=true;setBusy(true);setError('');
    const body=JSON.stringify({command,payload});if(attempt.current?.body!==body)attempt.current={body,key:crypto.randomUUID()};
    try{await billingCommand(command,payload,attempt.current.key);await reload();form?.reset();toast('Guardado.');}
    catch(error){setError((error as Error).message);}finally{sending.current=false;setBusy(false);}
  }
  const history=(id:string)=>applications.filter(application=>application.document_id===id);
  const available=(payment:CustomerPayment)=>Number(payment.amount)-applications.filter(a=>a.payment_id===payment.id)
    .reduce((sum,a)=>sum+(a.kind==='Aplicacion'?1:-1)*Number(a.amount),0)-refunds.filter(r=>r.payment_id===payment.id).reduce((sum,r)=>sum+Number(r.amount),0);
  return <>
    {can('expenses.write')&&<PaymentImportPanel onPublished={reload}/>}
    {can('expenses.write')&&<GroupedDocumentForm bookings={bookings} onChange={reload}/>}
    <div className="panel p-5 mb-5"><label className="form-field"><span>Ver saldos al día</span><input type="date" value={cutoff} onChange={event=>setCutoff(event.target.value)}/></label>
      <p className="mt-3">Por cobrar: <strong>{money(documents.reduce((sum,d)=>sum+Number(d.balance),0))}</strong> · Vencido: <strong>{money(documents.filter(d=>d.days_overdue>0).reduce((sum,d)=>sum+Number(d.balance),0))}</strong></p>
    </div>
    {can('expenses.write')&&<div className="grid gap-5 xl:grid-cols-2 mb-5">
      <details className="panel p-5"><summary>Emitir un importe a cobrar</summary><form className="operation-form" onSubmit={event=>{event.preventDefault();const form=event.currentTarget;const f=new FormData(form);
        const operation=String(f.get('operation'));void submit('issue',{description:String(f.get('description')),amount:String(f.get('amount')),date:String(f.get('date')),dueOn:String(f.get('dueOn')),
          ...(operation.startsWith('order:')?{orderId:operation.slice(6)}:{reservationId:operation.slice(8)})},form);
      }}><label className="form-field"><span>Trabajo o alquiler</span><select aria-label="Trabajo o alquiler" name="operation" required>
        {bookings.map(r=><option value={`booking:${r.id}`} key={r.id}>{r.vehicle_snapshot.plate} · {r.customer_snapshot.name} · Alquiler</option>)}
        {data.orders.filter(order=>!order.internalJob&&data.vehicles.find(v=>v.id===order.vehicleId)?.ownership!=='Propio').map(o=><option key={o.id} value={`order:${o.id}`}>{folio('OT',o.id)} · {o.service}</option>)}
      </select></label><label className="form-field"><span>Concepto</span><input name="description" required/></label>
        <label className="form-field"><span>Importe (USD)</span><input name="amount" type="number" min="0.01" step="0.01" required/></label>
        <label className="form-field"><span>Fecha de emisión</span><input name="date" type="date" defaultValue={localToday()} required/></label>
        <label className="form-field"><span>Fecha límite de pago</span><input name="dueOn" type="date" defaultValue={localToday()} required/></label>
        <Button type="submit" disabled={busy}>Emitir importe</Button>
      </form></details>
      <details className="panel p-5"><summary>Registrar dinero recibido sin asociar</summary><form className="operation-form" onSubmit={event=>{event.preventDefault();const form=event.currentTarget;const f=new FormData(form);
        void submit('pay',Object.fromEntries(['customerId','amount','date','method','account','reference'].map(key=>[key,String(f.get(key))])),form);
      }}><label className="form-field"><span>Cliente</span><select aria-label="Cliente" name="customerId" required>{data.customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="form-field"><span>Importe recibido (USD)</span><input name="amount" type="number" min="0.01" step="0.01" required/></label>
        <label className="form-field"><span>Fecha del cobro</span><input name="date" type="date" defaultValue={localToday()} required/></label>
        <label className="form-field"><span>¿Cómo pagó?</span><select aria-label="¿Cómo pagó?" name="method">{MONEY_METHODS.map(method=><option key={method}>{method}</option>)}</select></label>
        <NamedAccount name="account" label="¿A dónde entró?" accounts={knownAccounts(payments.map(payment=>payment.account))}/>
        <label className="form-field"><span>Referencia</span><input name="reference" required/></label><Button type="submit" disabled={busy}>Guardar recibo</Button>
      </form></details>
    </div>}
    <section className="panel adjust-table"><div className="table-scroll"><AdaptiveTable><thead><tr><th>Importe emitido</th><th>Vencimiento</th><th>Importe / saldo</th><th>Cobros y ajustes</th></tr></thead>
      <tbody>{page.items.map(document=><tr key={document.id}><td><span className="folio-link">{folio('CAR',document.folio_number)}</span><strong>{documentConcept(document.description)}</strong><small>{document.customer_snapshot.name}</small>{document.external_reference&&<small>{document.external_reference}</small>}</td>
        <td>{shortDay(document.due_on)}<small>{dueLabel(document)}</small></td><td>{money(document.amount)} / <strong>{money(document.balance)}</strong></td>
        <td><details><summary>Ver pagos y ajustes</summary>{history(document.id).map(a=><p key={a.id} className="mt-2">{applicationLabel(a.kind)} · {money(a.amount)} · {shortDay(a.effective_on)}{a.reason!=='Aplicación confirmada'&&<small>{a.reason}</small>}</p>)}
          {document.grouped?<GroupedDocumentActions documentId={document.id} payments={payments.filter(p=>p.customer_id===document.current_customer_id||p.customer_id===document.customer_id)} onChange={reload}/>:
          can('expenses.write')&&<form className="operation-form" onSubmit={event=>{event.preventDefault();const f=new FormData(event.currentTarget);void submit(String(f.get('command')) as BillingCommand,
            {documentId:document.id,paymentId:f.get('paymentId')||null,amount:String(f.get('amount')),date:String(f.get('date')),reason:String(f.get('reason')),refundAccount:String(f.get('refundAccount')??''),refundMethod:String(f.get('refundMethod')??'')});
          }}><AdjustmentFields accounts={knownAccounts(payments.map(payment=>payment.account))}
              receipts={payments.filter(p=>p.customer_id===document.current_customer_id||p.customer_id===document.customer_id||data.customers.find(c=>c.id===document.current_customer_id)?.aliases?.some(alias=>'id' in alias&&alias.id===p.customer_id))
                .map(p=>({id:p.id,label:[folio('REC',p.folio_number),p.reference,money(p.amount),`sin usar ${money(available(p))}`].filter(Boolean).join(' · ')}))}/>
            <label className="form-field"><span>Importe (USD)</span><input name="amount" type="number" min="0.01" step="0.01" required/></label>
             <label className="form-field"><span>Fecha</span><input name="date" type="date" defaultValue={localToday()} required/></label>
            <label className="form-field"><span>Motivo</span><input name="reason" required/></label><Button type="submit" disabled={busy}>Guardar</Button>
          </form>}
        </details></td></tr>)}</tbody></AdaptiveTable></div>{!documents.length&&<p className="p-5">No hay importes emitidos hasta esa fecha.</p>}<Pagination {...page}/></section>
    <details className="panel p-5 mt-5"><summary className="font-semibold">Pagos recibidos</summary>{payments.map(p=>{const free=available(p);return <div key={p.id} className="mt-3">
      <span className="folio-link">{folio('REC',p.folio_number)}</span> · {data.customers.find(c=>c.id===p.customer_id)?.name??'Sin cliente'} · {p.reference||'Sin referencia'} · {money(p.amount)} · sin usar {money(free)}<small className="block">{p.method} · {p.account} · {shortDay(p.paid_on)}</small>
      {/* An advance has no document to adjust, so its money is given back from the receipt itself. */}
      {free>0&&can('expenses.write')&&<details><summary>Devolver lo que no se ha usado</summary><form className="operation-form" onSubmit={event=>{event.preventDefault();const form=event.currentTarget;const f=new FormData(form);
        void submit('refund',{paymentId:p.id,...Object.fromEntries(['amount','date','reason','refundMethod','refundAccount'].map(key=>[key,String(f.get(key))]))},form);
      }}><label className="form-field"><span>Importe que devuelve (USD)</span><input name="amount" type="number" min="0.01" max={free.toFixed(2)} step="0.01" defaultValue={free.toFixed(2)} required/></label>
        <label className="form-field"><span>Fecha</span><input name="date" type="date" defaultValue={localToday()} required/></label>
        <label className="form-field"><span>¿Cómo se devolvió?</span><select aria-label="¿Cómo se devolvió?" name="refundMethod" defaultValue={p.method}>{MONEY_METHODS.map(method=><option key={method}>{method}</option>)}</select></label>
        <NamedAccount name="refundAccount" label="¿De qué cuenta sale el dinero?" accounts={knownAccounts(payments.map(payment=>payment.account))}/>
        <label className="form-field"><span>Motivo</span><input name="reason" required/></label><Button type="submit" disabled={busy}>Guardar devolución</Button></form></details>}
    </div>;})}</details>
    {error&&<p className="form-error mt-4" role="alert">{error}</p>}
  </>;
}
