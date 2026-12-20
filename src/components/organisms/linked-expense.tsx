'use client';
import {useEffect,useState} from 'react';
import {Plus,Link2,Trash2} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {shortDay} from '@/controladores/document-concept';
import {useCaseAction} from '@/hooks/use-case-action';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {money} from '@/controladores/finanzas';
import {splitRemainder,workLabel} from '@/controladores/linked-money';
import {linkWorkshopExpense,loadExpenseInbox,type ExpenseAllocation,type UnlinkedExpense} from '@/lib/supabase/connected-money';
import styles from './money-workspace.module.css';

// One more trabajo for the same outlay. A single line still carries the whole amount, so the
// operator only types a split once the split actually exists.
export function addExpenseLine(lines:ExpenseAllocation[],total:string):ExpenseAllocation[]{
  return[...lines.map(line=>({...line,amount:lines.length>1?line.amount:total})),{orderId:'',amount:''}];
}

export function ExpenseDestinations({lines,onChange,total,splitAction=true}:{lines:ExpenseAllocation[];
  onChange:(lines:ExpenseAllocation[])=>void;total:string;splitAction?:boolean}){
  const {data}=useBusiness();const split=lines.length>1;
  const remainder=splitRemainder(total,split?lines.map(line=>line.amount):[total]);
  return <div className={styles.allocations}>
    {lines.map((line,index)=><div key={index} className={styles.allocation}>
      <label className="form-field"><span>{split?`Trabajo ${index+1}`:'Trabajo'}</span><select aria-label={split?`Trabajo ${index+1}`:'Trabajo'} required value={line.orderId}
        onChange={event=>onChange(lines.map((entry,i)=>i===index?{...entry,orderId:event.target.value}:entry))}>
        <option value="">Seleccionar trabajo y cliente</option>{data.orders.map(job=><option key={job.id} value={job.id}>
          {workLabel(data,job.id)}{job.status==='Entregado'?' · Entregado':''}</option>)}</select></label>
      {split&&<label className="form-field"><span>Importe para este trabajo (USD)</span><input required type="number" min="0.01" step="0.01" value={line.amount}
        onChange={event=>onChange(lines.map((entry,i)=>i===index?{...entry,amount:event.target.value}:entry))}/></label>}
      {split&&<Button type="button" variant="ghost" aria-label={`Quitar trabajo ${index+1}`} onClick={()=>onChange(lines.filter((_,i)=>i!==index))}><Trash2 size={16}/></Button>}
    </div>)}
    {splitAction&&<Button type="button" variant="outline" disabled={lines.length>=50}
      onClick={()=>onChange(addExpenseLine(lines,total))}><Plus size={15}/>Repartir entre más trabajos</Button>}
    {split&&<p className={styles.splitSummary} role="status">Total del gasto: <strong>{money(Number(total)||0)}</strong> · {remainder===null?'Complete los importes':
      remainder===0?'Reparto completo':remainder>0?`Falta repartir ${money(remainder/100)}`:`El reparto supera el gasto en ${money(-remainder/100)}`}</p>}
  </div>;
}

export function ExpenseInbox({orderId,onChange}:{orderId?:string;onChange:()=>Promise<void>}){
  const [expenses,setExpenses]=useState<UnlinkedExpense[]>([]);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
  const [selected,setSelected]=useState<UnlinkedExpense>();
  async function reload(){setLoading(true);try{setExpenses(await loadExpenseInbox());setError('');}finally{setLoading(false);}}
  useEffect(()=>{let active=true;void loadExpenseInbox().then(rows=>{if(active){setExpenses(rows);setLoading(false);}})
    .catch(error=>{if(active){setError(error.message);setLoading(false);}});return()=>{active=false;};},[]);
  // Nothing waiting means nothing to show: the section appears only when there is work in it.
  if(!error&&!expenses.length)return null;
  return <details className={styles.inbox}>
    <summary>Gastos del taller por asociar ({expenses.length}){error?' · Error de consulta':''}</summary>
    <header><div><h3><Link2 size={17}/>Gastos ya registrados, por asociar</h3><p>Use el movimiento original del diario; no vuelva a cargar el gasto en este trabajo.</p></div>
      <Button variant="ghost" disabled={loading} onClick={()=>{void reload().catch(e=>setError(e.message));}}>Actualizar</Button></header>
    {loading?<p role="status">Consultando gastos…</p>:!expenses.length?<p>No hay gastos de taller por asociar.</p>:<div className={styles.inboxList}>
      {expenses.map(expense=><div key={expense.id}><div><strong>{expense.concept}</strong><small>{expense.id} · {shortDay(expense.date)} · {expense.account}</small></div>
        <span>{money(expense.amount)}</span><Button variant="outline" onClick={()=>setSelected(expense)}>Asociar a trabajo</Button></div>)}</div>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    {selected&&<LinkExpenseDialog key={selected.id} expense={selected} orderId={orderId} onClose={()=>setSelected(undefined)}
      onChange={async()=>{await onChange();await reload();}}/>}
  </details>;
}
export function LinkExpenseDialog({expense,orderId,onClose,onChange}:{expense:Pick<UnlinkedExpense,'id'|'amount'|'concept'|'date'>;orderId?:string;onClose:()=>void;onChange:()=>Promise<void>}){
  const {refresh}=useBusiness();const [lines,setLines]=useState<ExpenseAllocation[]>([{orderId:orderId??'',amount:String(expense.amount)}]);
  const {busy,error,execute}=useCaseAction(async()=>{await refresh();await onChange();});
  const remainder=splitRemainder(String(expense.amount),lines.length===1?[String(expense.amount)]:lines.map(line=>line.amount));
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent closeDisabled={busy} className={styles.dialog}>
    <DialogTitle className="text-xl font-semibold">Asociar gasto existente</DialogTitle><DialogDescription className="text-sm text-muted-foreground mt-2">
      {expense.id} · {shortDay(expense.date)} · {expense.concept}</DialogDescription>
    <form className="operation-form" onSubmit={event=>{
      event.preventDefault();const f=new FormData(event.currentTarget);const payload={expenseId:expense.id,reason:String(f.get('reason')),
        allocations:lines.map(line=>({...line,amount:lines.length===1?String(expense.amount):line.amount}))};
      void execute('money.link_expense',payload,key=>linkWorkshopExpense(payload,key)).then(saved=>{if(saved)onClose();});
    }}><fieldset disabled={busy} className={styles.fieldset}><p className={styles.originalAmount}>Salida original <strong>{money(expense.amount)}</strong></p>
      <ExpenseDestinations lines={lines} onChange={setLines} total={String(expense.amount)}/>
      <label className="form-field"><span>Motivo de la asociación</span><input name="reason" required maxLength={2000}/></label>
      <p className="inline-note">Se conservan el importe, la fecha y el comprobante originales. El vínculo no crea otro pago ni un cargo al cliente.</p>
      {error&&<p role="alert" className="form-error">{error}</p>}
      <div className="form-footer"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={remainder!==0}>
        {busy?'Asociando…':'Confirmar vínculo sin duplicar gasto'}</Button></div>
    </fieldset></form>
  </DialogContent></Dialog>;
}
