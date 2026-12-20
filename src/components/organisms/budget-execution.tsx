'use client';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {Plus} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {useCaseAction} from '@/hooks/use-case-action';
import {usePayment} from '@/hooks/use-payment';
import {Button} from '@/components/ui/button';
import {PaymentFields} from '@/components/molecules/payment-fields';
import {money} from '@/controladores/finanzas';
import {budgetRelation,choiceOf,estimatedProfit,lineProgress,lineTargetId,pendingSpend,spendGap,unregisteredSpend,type RelationChoice,type SpendGap} from '@/controladores/expense-entry';
import {diaryHref} from '@/controladores/linked-money';
import {localToday} from '@/lib/supabase/billing';
import {payDirectPurchase} from '@/lib/supabase/workshop';
import type {CaseFile} from '@/lib/supabase/cases';
import {assignBudgetCost,loadBudgetExecution,type BudgetCost,type BudgetExecution,type BudgetLine} from '@/lib/supabase/budget-execution';
import {CaseCostAllocations} from './case-cost-allocations';
import {ExpenseInbox} from './linked-expense';
import {ExpenseRelation} from './expense-relation';
import styles from './budget-execution.module.css';

const shortDate=(date:string):string=>new Intl.DateTimeFormat('es-SV',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
const groupNames:Record<BudgetCost['group'],string>={line:'',proposed:'Espera aprobación del cliente',additional:'Adicional aprobado',
  business:'Lo asume el negocio',review:'Falta decidir'};
const gapText=({kind,amount}:SpendGap):string=>({over:`${money(amount)} más`,equal:'Igual a lo previsto',left:`Quedan ${money(amount)}`,
  saved:`${money(amount)} menos`,unplanned:'No estaba previsto',none:'—'})[kind];
interface Props {orderId:string;file?:CaseFile;onChange:()=>Promise<void>;}

// Every expense of the job against the budget that governs it. Lines plus «outside» always add up
// to the total spent, so no recorded dollar can be missing from this view.
export function BudgetExecutionPanel(props:Props){
  const {can}=useBusiness();
  if(!can('expenses.read')||props.file?.financialAccess===false)return <p className="inline-note">Información financiera restringida.</p>;
  return <Panel key={props.orderId} {...props}/>;
}
function Panel({orderId,file,onChange}:Props){
  const {data,can,open}=useBusiness();
  const [budget,setBudget]=useState<BudgetExecution|null>(null);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  const request=useRef(0);
  const reload=useCallback(async()=>{
    const token=++request.current;setLoading(true);
    try{const next=await loadBudgetExecution(orderId);if(token===request.current){setBudget(next);setError(next?'':'No se encontró el trabajo.');}}
    catch(cause){if(token===request.current)setError((cause as Error).message);}
    finally{if(token===request.current)setLoading(false);}
  },[orderId]);
  // The shared data changes after every saved movement, also from the global dialog.
  useEffect(()=>{void reload();return()=>{request.current++;};},[reload,data]);
  if(!budget)return error?<div role="alert" className="form-error">{error} <Button variant="outline" size="sm" onClick={()=>{void reload();}}>Reintentar</Button></div>
    :<p role="status" className="field-hint">Consultando gastos del trabajo…</p>;
  const writable=can('expenses.write');const shared={budget,file,writable,onChange};
  return <section className={styles.panel} aria-label="Gastos contra el presupuesto" aria-busy={loading}>
    <header className={styles.heading}><h2>Gastos contra el presupuesto</h2>
      {writable&&<Button onClick={()=>open('gasto',orderId)}><Plus size={16}/>Registrar gasto</Button>}</header>
    {error&&<p role="alert" className="form-error">{error}</p>}
    <Summary budget={budget}/>
    {budget.lines.length>0&&<div className={styles.table}><div className={styles.columns} aria-hidden="true"><span>Repuesto o trabajo</span><span>Presupuesto</span><span>Gasto real</span><span>Diferencia</span></div>
      <ul className={styles.lines}>{budget.lines.map(line=><LineRow key={line.index} line={line} {...shared}/>)}</ul></div>}
    {!budget.lines.length&&<p className={styles.empty}>Este trabajo todavía no tiene presupuesto. Los gastos que registre quedan aquí y podrá relacionarlos después.</p>}
    {budget.outside.length>0&&<section className={styles.outside} aria-label="Gastos que no estaban en el presupuesto">
      <h3>No estaban en el presupuesto <span>{money(budget.outsideActual)}</span></h3>
      <ul>{budget.outside.map(cost=><CostRow key={cost.id+cost.group} cost={cost} line={null} {...shared}/>)}</ul></section>}
    {writable&&<ExpenseInbox orderId={orderId} onChange={onChange}/>}
  </section>;
}

/** The same figures for screens that only need the result of the job, without its lines. */
export function BudgetSnapshot({orderId}:{orderId:string}){
  const {can,data}=useBusiness();const [budget,setBudget]=useState<BudgetExecution|null>(null);const allowed=can('expenses.read');
  useEffect(()=>{let active=true;if(allowed)void loadBudgetExecution(orderId).then(next=>{if(active)setBudget(next);}).catch(()=>{if(active)setBudget(null);});
    return()=>{active=false;};},[orderId,data,allowed]);
  return budget&&(budget.quoteId||budget.actual>0)?<div className={styles.panel}><Summary budget={budget}/></div>:null;
}

function Summary({budget}:{budget:BudgetExecution}){
  const approved=budget.quoteStatus==='Aprobado',delivered=budget.status==='Entregado';
  const profit=estimatedProfit(budget),pending=pendingSpend(budget),missing=unregisteredSpend(budget);const loss=(profit??0)<0;
  const gap=spendGap(budget.budgeted,budget.actual,delivered);
  return <><dl className={styles.summary}>
    {!budget.internal&&<div><dt>{approved?'Precio aprobado':'Precio propuesto'}</dt><dd>{budget.price===null?'Sin presupuesto':money(budget.price)}</dd></div>}
    <div><dt>Costo previsto</dt><dd>{budget.budgeted===null?'Sin definir':money(budget.budgeted)}</dd>{budget.quoteId&&!budget.costComplete&&<small>Faltan costos por definir</small>}</div>
    <div data-gap={gap.kind}><dt>Gasto real</dt><dd>{money(budget.actual)}</dd>{budget.budgeted!==null&&gap.kind!=='equal'&&<small>{gap.kind==='left'?gapText(gap):`${gapText(gap)} que lo previsto`}</small>}
      {budget.supplierPending>0&&<small>Debe {money(budget.supplierPending)} a proveedores</small>}</div>
    {!budget.internal&&<div data-result={loss?'loss':'profit'}><dt>{delivered?'Ganancia':'Ganancia estimada'}</dt><dd>{profit===null?'—':money(profit)}</dd>
      {profit!==null&&pending>0&&<small>Ya descuenta {money(pending)} por gastar</small>}</div>}
  </dl>{missing>0&&<p className={styles.missing} role="status"><strong>Falta registrar {money(missing)} en gastos.</strong> El trabajo terminó y hay repuestos previstos sin ningún gasto anotado.</p>}</>;
}

interface Shared {budget:BudgetExecution;file?:CaseFile;writable:boolean;onChange:()=>Promise<void>;}
function LineRow({line,...shared}:Shared&{line:BudgetLine}){
  const {open}=useBusiness();const progress=lineProgress(line);const gap=spendGap(line.planned,line.actual,shared.budget.status==='Entregado');
  return <li className={styles.line} data-state={progress.state}>
    <div className={styles.lineHead}><div className={styles.item}><strong>{line.description}</strong><small>{[Number(line.quantity)!==1&&`${line.quantity} unidades`,!shared.budget.internal&&`Cliente paga ${money(line.price)}`].filter(Boolean).join(' · ')}</small></div>
      <p className={styles.figure}><small>Presupuesto</small>{line.planned===null?'Sin definir':money(line.planned)}</p>
      <p className={styles.figure} data-real="true"><small>Gasto real</small>{money(line.actual)}</p>
      <p className={styles.figure} data-gap={gap.kind}><small>Diferencia</small><span>{gapText(gap)}</span></p>
      {shared.writable&&<Button variant="outline" size="sm" aria-label={`Registrar gasto de ${line.description}`}
        onClick={()=>open('gasto',lineTargetId(shared.budget.orderId,line.index))}><Plus size={14}/>Gasto</Button>}</div>
    <div className={styles.bar} aria-hidden="true"><i style={{width:`${progress.percent}%`}}/></div>
    {line.costs.length>0&&<ul>{line.costs.map(cost=><CostRow key={cost.id} cost={cost} line={line.index} {...shared}/>)}</ul>}
  </li>;
}

function CostRow({cost,line,budget,file,writable,onChange}:Shared&{cost:BudgetCost;line:number|null}){
  const [action,setAction]=useState<'assign'|'pay'|'split'|''>('');
  const toggle=(next:typeof action)=>setAction(current=>current===next?'':next);
  const source=file?.costs?.find(row=>row.id===cost.id);const done=async()=>{setAction('');await onChange();};
  return <li className={styles.cost} data-group={cost.group}>
    <div className={styles.costHead}><div><strong>{cost.description}</strong>
      <small>{shortDate(cost.date)} · {[cost.method??'Crédito',cost.supplier].filter(Boolean).join(' · ')}{cost.account&&` · ${cost.account}`}</small>
      {groupNames[cost.group]&&<span className={styles.tag}>{groupNames[cost.group]}{cost.proposedPrice!==null&&` · ${money(cost.proposedPrice)}`}</span>}</div>
      <b>{money(cost.amount)}</b></div>
    <div className={styles.actions}>
      {writable&&cost.owed>0&&<button type="button" aria-expanded={action==='pay'} onClick={()=>toggle('pay')}>Pagar {money(cost.owed)} al proveedor</button>}
      {writable&&<button type="button" aria-expanded={action==='assign'} onClick={()=>toggle('assign')}>{cost.group==='review'?'Relacionar con el presupuesto':'Cambiar relación'}</button>}
      {writable&&source&&budget.status!=='Entregado'&&<button type="button" aria-expanded={action==='split'} onClick={()=>toggle('split')}>Repartir</button>}
      <Link href={diaryHref(budget.orderId,undefined,cost.date)}>Ver en el diario</Link></div>
    {action==='assign'&&<AssignForm cost={cost} line={line} budget={budget} onDone={done}/>}
    {action==='pay'&&<PayForm cost={cost} onDone={done}/>}
    {action==='split'&&source&&file&&<CaseCostAllocations file={file} cost={source} onChange={done}/>}
  </li>;
}

function AssignForm({cost,line,budget,onDone}:{cost:BudgetCost;line:number|null;budget:BudgetExecution;onDone:()=>Promise<void>}){
  const [choice,setChoice]=useState<RelationChoice|''>(()=>choiceOf(cost,line));const [price,setPrice]=useState(cost.proposedPrice?.toFixed(2)??'');
  const {busy,error,execute}=useCaseAction(onDone);
  const delivered=budget.status==='Entregado';
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!choice)return;
    const reason=String(new FormData(event.currentTarget).get('reason')??'').trim();
    const payload={costId:cost.id,expectedVersion:cost.version,relation:budgetRelation(choice,budget,price),reason};
    void execute('budget.assign',payload,key=>assignBudgetCost(payload,key));
  }
  return <form className={styles.form} onSubmit={submit}><fieldset disabled={busy}>
    <ExpenseRelation name={`relation-${cost.id}`} budget={budget} choice={choice} onChoice={setChoice} price={price} onPrice={setPrice}/>
    {delivered&&<label className="form-field"><span>Motivo (el trabajo ya se entregó)</span><input name="reason" required maxLength={2000}/></label>}
    {error&&<p role="alert" className="form-error">{error}</p>}
    <Button type="submit" disabled={!choice||choice===choiceOf(cost,line)}>{busy?'Guardando…':'Guardar relación'}</Button>
  </fieldset></form>;
}

function PayForm({cost,onDone}:{cost:BudgetCost;onDone:()=>Promise<void>}){
  const payment=usePayment();const [amount,setAmount]=useState(cost.owed.toFixed(2));
  const {busy,error,execute}=useCaseAction(onDone);
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!payment.account.trim())return;
    const payload={amount,date:String(new FormData(event.currentTarget).get('date')),method:payment.method,account:payment.account.trim()};
    void execute('supplier.pay',{costId:cost.id,...payload},key=>payDirectPurchase(cost.id,payload,key));
  }
  return <form className={styles.form} onSubmit={submit}><fieldset disabled={busy}>
    <div className="form-grid"><label className="form-field"><span>Importe (USD)</span><input type="number" inputMode="decimal" min="0.01" step="0.01" max={cost.owed} required value={amount} onChange={event=>setAmount(event.target.value)}/></label>
      <label className="form-field"><span>Fecha</span><input name="date" type="date" required min={cost.date} max={localToday()} defaultValue={localToday()}/></label></div>
    <PaymentFields payment={payment} methodLabel="¿Cómo se pagó?" accountLabel="¿De dónde salió?"/>
    <p className="field-hint">El costo ya está contado: este pago solo baja la deuda con {cost.supplier||'el proveedor'}.</p>
    {error&&<p role="alert" className="form-error">{error}</p>}
    <Button type="submit">{busy?'Guardando…':'Guardar pago'}</Button>
  </fieldset></form>;
}
