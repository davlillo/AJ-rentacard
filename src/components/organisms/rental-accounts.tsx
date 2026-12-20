'use client';
import {useEffect,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {Button} from '@/components/ui/button';
import {applicationLabel,documentConcept,shortDay} from '@/controladores/document-concept';
import {useBusiness} from '@/hooks/use-business';
import {money} from '@/controladores/finanzas';
import {folio} from '@/controladores/folios';
import {rentalAccounts,rentalElapsed,rentalMoneyEvidence,rentalReconciliationAlarm} from '@/controladores/rental-lifecycle';
import {rentalAccountsDecision,type RentalAccountsAction,type RentalAccountsMode} from '@/controladores/rental-accounts-state';
import {ReceiptDialog} from '@/components/organisms/linked-receipt';
import {RentalIssueModal} from '@/components/organisms/rental-periods';
import {Dialog} from '@/components/ui/dialog';
import {operationMoney} from '@/controladores/operation-money';
import {diaryHref} from '@/controladores/linked-money';
import type {CaseFile} from '@/lib/supabase/cases';
import type {Reservation} from '@/lib/supabase/reservations';
import styles from './rental-accounts.module.css';
import {Disclosure} from '@/components/organisms/disclosure';

type Intent='collect'|'advance';

// The state pill of the stage: the unknown amount never reads as paid.
const modeLabels:Record<RentalAccountsMode,string>={
  'financial-unavailable':'Restringido','undefined-amount':'Importe por definir','to-issue':'Por emitir',
  'to-collect':'Por cobrar','review-overissued':'Revisar diferencia','settled':'Saldado','free-agreement':'Sin importe',
};

// Cuentas: three figures, one status line and the one action the financial state calls for. The
// decision (which state, which action) comes from the shared accounts helper, never from a local
// pending check: an open-ended rental with nothing issued is "por definir", not settled.
export function RentalAccounts({file,booking,onChange,onOpenExtension,onOpenClosing}:{
  file:CaseFile;booking:Reservation;onChange:()=>Promise<void>;
  /** Kept for callers that still pass it; the collection now lives inside the stage. */
  collectionSlot?:ReactNode;onOpenExtension?:()=>void;onOpenClosing?:()=>void;
}){
  const {can}=useBusiness();
  const [intent,setIntent]=useState<Intent|null>(null);
  const [issuing,setIssuing]=useState(false);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
  // Money is visible only with the current permission; a cached dialog never survives a revocation.
  const allowed=file.financialAccess&&can('expenses.read');
  const writable=allowed&&can('expenses.write');
  const accounts=rentalAccounts(rentalMoneyEvidence(file,booking,rentalElapsed(booking,now).estimate));
  const documents=file.documents??[];
  const payable=documents.filter(document=>!document.grouped&&Number(document.scope_balance)>0);
  // The grouped share is a subset of the same persisted balance; it is never a second money calculation.
  const groupedShare=documents.filter(document=>document.grouped)
    .reduce((sum,document)=>sum+Number(document.scope_balance),0);
  const advances=(file.advances??[]).filter(payment=>Number(payment.available_amount)>0);
  const decision=rentalAccountsDecision({accounts:allowed?accounts:null,booking,
    advances:advances.length,
    writable:!!writable,ordersWrite:can('orders.write')});
  const advanceTotal=operationMoney(file).advances;const afterAdvance=Math.max(0,Math.round((decision.pending-advanceTotal)*100)/100);
  const canIssue=decision.canIssue;
  useEffect(()=>{if(!allowed)setIntent(null);},[allowed]);
  useEffect(()=>{if(!canIssue)setIssuing(false);},[canIssue]);
  const revision=documents.map(document=>document.id+':'+document.scope_balance).join('|')+
    (file.advances??[]).map(payment=>payment.id+':'+payment.available_amount).join('|');
  if(!allowed)return <section className="panel p-5" aria-label="Cuentas del alquiler">
    <h2 className={styles.title}>Cuentas</h2>
    <p className="inline-note mt-4">Información financiera restringida. Se requiere el permiso de lectura de gastos.</p>
  </section>;
  // The reconciliation alarm says agreed against issued; with it on screen the status line is not repeated.
  const alarm=rentalReconciliationAlarm(accounts);
  const unknown=decision.mode==='undefined-amount';
  // Before anything is issued the customer can still leave money: it is received here as an advance.
  const offerAdvance=writable&&!payable.length&&booking.status==='Confirmada'&&['to-issue','undefined-amount'].includes(decision.mode);
  function run(action:RentalAccountsAction|null){
    if(!action)return;
    if(action.key==='define-amount'||action.key==='issue-amount')setIssuing(true);
    else if(action.key==='collect')setIntent('collect');
    else if(action.key==='close')onOpenClosing?.();
  }
  const button=(action:RentalAccountsAction|null,primary:boolean)=>action&&(action.key!=='close'||onOpenClosing)&&
    <Button key={action.key} variant={primary?'default':'outline'} onClick={()=>run(action)}>{action.label}</Button>;
  return <section className="panel p-5" aria-label="Cuentas del alquiler">
    <header className={styles.head}>
      <h2 className={styles.title}>Cuentas</h2>
      <span className={styles.pill} data-mode={decision.mode}>{modeLabels[decision.mode]}</span>
    </header>
    <dl className={styles.facts} aria-label="Resumen de cuentas">
      <div><dt>Acordado</dt><dd className={decision.agreed===null?styles.unknown:undefined}>
        {decision.agreed===null?'Por definir':money(decision.agreed)}</dd></div>
      <div><dt>Cobrado</dt><dd>{money(decision.paid)}</dd></div>
      <div className={!unknown&&decision.pending>0?styles.pending:undefined}><dt>Pendiente</dt>
        <dd className={unknown?styles.unknown:undefined}>{unknown?'Por definir':money(decision.pending)}</dd></div>
    </dl>
    {alarm?<p className={styles.alarm} data-testid="reconciliation-alarm">{alarm.text}</p>:
      <p className={styles.status} role="status">{decision.status}</p>}
    {/* Money already received is stated next to what is owed: it must never be asked for twice. */}
    {advanceTotal>0&&<p className={styles.context} role="status"><strong>El cliente ya dejó {money(advanceTotal)} de anticipo.</strong>
      {decision.pending>0&&!unknown&&` Al usarlo quedarían ${money(afterAdvance)} por cobrar.`}{!payable.length&&decision.pending>0&&' Emita el importe para poder usarlo.'}</p>}
    {groupedShare>0&&<p className={styles.context}>{money(groupedShare)} es parte de un documento agrupado y se cobra
      en <Link className="text-link" href={`/cobros/?operacion=${encodeURIComponent(booking.id)}`}>Cobros →</Link></p>}
    {(decision.primary||decision.secondary||offerAdvance||decision.showAdvances&&payable.length>0)&&<div className={styles.actions}>
      {button(decision.primary,true)}
      {button(decision.secondary,!decision.primary)}
      {decision.showAdvances&&payable.length>0&&<Button variant="outline" onClick={()=>setIntent('advance')}>Usar anticipo</Button>}
      {offerAdvance&&<Button variant="outline" onClick={()=>setIntent('collect')}>Registrar anticipo</Button>}
    </div>}
    {decision.showExtension&&onOpenExtension&&<button type="button" className={`text-link ${styles.extension}`}
      onClick={onOpenExtension}>Ampliar la fecha de devolución →</button>}
    <Disclosure className={styles.detail} label="Detalle de importes"
      hint={`${documents.length} ${documents.length===1?'documento':'documentos'} · ${(file.applications??[]).length} ${(file.applications??[]).length===1?'cobro':'cobros'}`}>
      <RentalBillingDetail file={file}/>
    </Disclosure>
    {canIssue&&<Dialog open={issuing} onOpenChange={setIssuing}>
      <RentalIssueModal open={issuing} booking={booking} vehicle={file.vehicle}
        agreed={accounts?accounts.agreed:null} pending={decision.pending}
        pendingToEmit={accounts?accounts.pendingToEmit:0} onChange={onChange}
        onClose={()=>setIssuing(false)}/>
    </Dialog>}
    {intent&&writable&&<ReceiptDialog customerId={booking.customer_id} reservationId={booking.id}
      documentId={payable.length===1?payable[0].id:undefined}
      initialAmount={intent==='collect'&&payable.length===1?Number(payable[0].scope_balance):undefined}
      revision={revision} staleGuard={intent==='collect'} onChange={onChange} onClose={()=>setIntent(null)}
      workshopContext={intent==='advance'?{mode:'existing',documents:payable.map(document=>({id:document.id,balance:Number(document.scope_balance)})),
        advanceIds:advances.map(payment=>payment.id)}:undefined}/>}
  </section>;
}

// The technical detail of the billing: what was issued, what was applied and what is still open.
// It never invents an amount; every row comes from the persisted scope of the folio.
export function RentalBillingDetail({file}:{file:CaseFile}){
  const booking=file.reservations[0];const amount=operationMoney(file);
  return <section aria-label="Importes documentados del alquiler">
    <dl className="detail-list">
      <div><dt>Importes emitidos al cliente</dt><dd>{money(amount.charged)}</dd></div>
      <div><dt>Cobros aplicados (netos)</dt><dd>{money(amount.paid)}</dd></div>
      <div><dt>Saldo pendiente del documento de cobro</dt><dd>{money(amount.balance)}</dd></div>
      <div><dt>Anticipos por aplicar</dt><dd>{money(amount.advances)}</dd></div>
    </dl>
    {(file.documents??[]).map(document=><article className="inline-note mt-3" key={document.id}>
      <strong>{folio('CAR',document.folio_number)} · {documentConcept(document.description)}</strong>
      <p>{shortDay(document.issued_on)} / {shortDay(document.due_on)} · Importe emitido de este alquiler: {money(document.scope_amount)} · Saldo: {money(document.scope_balance)}</p>
      {document.grouped&&<Link className="text-link" href={`/cobros/?operacion=${encodeURIComponent(booking.id)}`}>Documento agrupado: repartir recibos y ajustes por línea en Cobros →</Link>}
    </article>)}
    {(file.advances??[]).map(payment=><p className="inline-note mt-3" key={payment.id}>
      {folio('REC',payment.folio_number)} · Anticipo disponible: {money(payment.available_amount)} · {payment.reference}
      <br/><Link className="text-link" href={diaryHref(booking.id,'receipt:'+payment.id,payment.paid_on)}>Ver recibo original en diario →</Link>
    </p>)}
    <h3 className="font-semibold mt-4">Cobros aplicados</h3>
    {(file.applications??[]).map(application=><p className="inline-note mt-3" key={application.id}>
      {shortDay(application.effective_on)} · {applicationLabel(application.kind)} · {money(application.scope_amount)} · {application.reason}
      <br/><Link className="text-link" href={diaryHref(booking.id,'receipt:'+application.payment_id,
        file.payments?.find(payment=>payment.id===application.payment_id)?.paid_on)}>Ver recibo en diario →</Link>
    </p>)}
    <p className="inline-note mt-4">Los importes ya emitidos no se sustituyen por una estimación ni se recalculan al devolver antes.
      <Link className="text-link" href="/cobros/"> Revisar notas de crédito, aplicaciones o devoluciones en Cobros →</Link></p>
  </section>;
}
