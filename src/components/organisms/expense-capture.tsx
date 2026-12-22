'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {Plus} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {useCaseAction} from '@/hooks/use-case-action';
import {usePayment} from '@/hooks/use-payment';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {AccountSelect,CashBoxNotice,MethodSelect,PaymentFields} from '@/components/molecules/payment-fields';
import {CREDIT_METHOD} from '@/controladores/payment-methods';
import {budgetRelation,expenseTarget,workshopExpenseError,type ExpenseDestination,type RelationChoice} from '@/controladores/expense-entry';
import {rentalLabel,splitRemainder,workLabel} from '@/controladores/linked-money';
import {localToday} from '@/lib/supabase/billing';
import {recordLinkedExpense,type ExpenseAllocation} from '@/lib/supabase/connected-money';
import {loadBudgetExecution,recordWorkshopExpense,type BudgetExecution,type WorkshopExpensePayload} from '@/lib/supabase/budget-execution';
import {Disclosure} from './disclosure';
import {ExpenseRelation} from './expense-relation';
import {ExpenseDestinations,addExpenseLine} from './linked-expense';
import styles from './money-workspace.module.css';

const LATER='later';
const destinations:{value:Exclude<ExpenseDestination,''>;label:string;category:string}[]=[
  {value:'workshop',label:'Un trabajo del taller',category:'Taller'},{value:'reservation',label:'Un alquiler',category:'Renta'},
  {value:'vehicle',label:'Un vehículo',category:'Vehículo'},{value:'administration',label:'Administración',category:'Administración'},
  {value:'rental',label:'Alquileres en general',category:'Renta'}];

export function LinkedExpenseDialog(){
  const {modal,close,refresh}=useBusiness();
  return <ExpenseCapture initialId={modal.id} onClose={close} onChange={refresh}/>;
}

// The budget of the chosen job. A late answer of another job never replaces the current one.
function useBudget(orderId:string){
  const [budget,setBudget]=useState<BudgetExecution|null>(null);const [error,setError]=useState('');const [retry,setRetry]=useState(0);
  useEffect(()=>{let active=true;setBudget(null);setError('');
    if(orderId)void loadBudgetExecution(orderId).then(row=>{if(active){setBudget(row);if(!row)setError('No se encontró el trabajo.');}})
      .catch((cause:Error)=>{if(active)setError(cause.message);});
    return()=>{active=false;};},[orderId,retry]);
  return {budget,error,reload:()=>setRetry(value=>value+1)};
}

export function ExpenseCapture({initialId,onClose,onChange}:{initialId?:string;onClose:()=>void;onChange:()=>Promise<void>}){
  const {data}=useBusiness();const [target]=useState(()=>expenseTarget(initialId));const payment=usePayment();
  const [destination,setDestination]=useState<ExpenseDestination>(target.destination);
  const [concept,setConcept]=useState('');const [amount,setAmount]=useState('');const [category,setCategory]=useState('');
  const [orderId,setOrderId]=useState(target.orderId);const [lines,setLines]=useState<ExpenseAllocation[]>([]);
  const [choice,setChoice]=useState<RelationChoice|''>(target.line===null?'':`line:${target.line}`);const [price,setPrice]=useState('');
  const [supplier,setSupplier]=useState('');const [deposit,setDeposit]=useState('');const [depositMethod,setDepositMethod]=useState('Efectivo');
  const [depositPick,setDepositPick]=useState<string|null>(null);const depositAccount=depositPick??payment.suggest(depositMethod);
  const [validation,setValidation]=useState('');
  const {busy,error,execute}=useCaseAction(onChange);
  const workshop=destination==='workshop';const later=orderId===LATER;const split=lines.length>1;
  const single=workshop&&!later&&!split&&!!orderId;
  const {budget,error:budgetError,reload}=useBudget(single?orderId:'');
  const credit=single&&payment.method===CREDIT_METHOD;
  const delivered=workshop&&(split?lines:[{orderId}]).some(line=>data.orders.find(order=>order.id===line.orderId)?.status==='Entregado');
  const defaultCategory=destinations.find(item=>item.value===destination)?.category??'';
  const incomplete=!destination||(workshop&&(split?splitRemainder(amount,lines.map(line=>line.amount))!==0:!orderId||(single&&!budget)));

  // Opened from one line of the budget: its own name is the best starting concept.
  useEffect(()=>{const line=target.line===null?undefined:budget?.lines[target.line];
    if(line)setConcept(current=>current||line.description);},[budget,target.line]);
  function choose(next:RelationChoice){
    setChoice(next);setValidation('');
    const line=next.startsWith('line:')?budget?.lines[Number(next.slice(5))]:undefined;
    const suggested=budget?.lines.some(item=>item.description===concept);
    if(line&&(!concept.trim()||suggested))setConcept(line.description);
  }
  function changeDestination(next:ExpenseDestination){
    setDestination(next);setValidation('');
    if(next!=='workshop'&&payment.method===CREDIT_METHOD)payment.setMethod('Efectivo');
  }
  function saveWorkshop(common:{concept:string;category:string;date:string;support:string;reason:string}):void{
    const message=workshopExpenseError({choice,price,amount,credit,supplier,deposit,account:credit?depositAccount:payment.account});
    setValidation(message);if(message||!choice)return;
    const payload:WorkshopExpensePayload={orderId,concept:common.concept,category:common.category,amount,date:common.date,support:common.support,
      method:payment.method,account:credit?'':payment.account.trim(),relation:budgetRelation(choice,budget,price),
      ...(common.reason?{reason:common.reason}:{}),...(credit?{supplier:supplier.trim()}:{}),
      ...(credit&&deposit.trim()?{deposit:{amount:deposit,method:depositMethod,account:depositAccount.trim()}}:{})};
    void execute('budget.expense',{...payload},key=>recordWorkshopExpense(payload,key)).then(saved=>{if(saved)onClose();else reload();});
  }
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=new FormData(event.currentTarget);const text=(name:string)=>String(form.get(name)??'').trim();
    const common={concept:concept.trim(),category:category.trim()||defaultCategory,date:text('date'),support:text('support'),reason:text('reason')};
    if(single){saveWorkshop(common);return;}
    if(!payment.account.trim()){setValidation('Elija de qué cuenta o caja salió el dinero.');return;}
    setValidation('');
    const payload={concept:common.concept,category:common.category,amount,date:common.date,support:common.support,method:payment.method,account:payment.account.trim(),
      ...(workshop?{costCenterId:'workshop',allocations:later?[]:lines,reason:common.reason||'Reparto indicado al registrar el gasto.'}
        :destination==='vehicle'?{vehicleId:text('vehicleId')}:destination==='reservation'?{reservationId:text('reservationId')}:{costCenterId:destination})};
    void execute('money.expense',payload,key=>recordLinkedExpense(payload,key)).then(saved=>{if(saved)onClose();});
  }

  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent closeDisabled={busy} className={styles.dialog}>
    <DialogTitle className="text-2xl font-semibold">Registrar gasto</DialogTitle>
    <DialogDescription className="sr-only">Importe, destino del gasto y forma de pago.</DialogDescription>
    <form className="operation-form" onSubmit={submit}><fieldset disabled={busy} className={styles.fieldset}>
      <div className="form-grid"><label className="form-field"><span>¿En qué se gastó?</span><select aria-label="¿En qué se gastó?" required value={destination}
        onChange={event=>changeDestination(event.target.value as ExpenseDestination)}><option value="">Elegir destino</option>
        {destinations.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        {workshop&&!split&&<label className="form-field"><span>Trabajo</span><select aria-label="Trabajo" required value={orderId}
          onChange={event=>{setOrderId(event.target.value);setChoice('');setValidation('');if(event.target.value===LATER&&payment.method===CREDIT_METHOD)payment.setMethod('Efectivo');}}>
          <option value="">Elegir trabajo</option>{data.orders.map(job=><option key={job.id} value={job.id}>{workLabel(data,job.id)}{job.status==='Entregado'?' · Entregado':''}</option>)}
          <option value={LATER}>Todavía no sé a qué trabajo va</option></select></label>}
        {destination==='vehicle'&&<label className="form-field"><span>Vehículo</span><select aria-label="Vehículo" name="vehicleId" required defaultValue={target.vehicleId}>
          <option value="">Elegir vehículo</option>{data.vehicles.map(car=><option key={car.id} value={car.id}>{[car.plate,`${car.brand} ${car.model}`].filter(Boolean).join(' · ')}</option>)}</select></label>}
        {destination==='reservation'&&<label className="form-field"><span>Alquiler</span><select aria-label="Alquiler" name="reservationId" required defaultValue={target.reservationId}>
          <option value="">Elegir alquiler</option>{data.reservationHistory?.map(rental=><option key={rental.id} value={rental.id}>{rentalLabel(data,rental.id)}</option>)}</select></label>}
      </div>
      <div className="form-grid"><label className="form-field"><span>Importe (USD)</span><input type="number" inputMode="decimal" min="0.01" step="0.01" required value={amount} onChange={event=>setAmount(event.target.value)}/></label>
        <label className="form-field"><span>Fecha</span><input name="date" type="date" required max={localToday()} defaultValue={localToday()}/></label></div>
      {workshop&&later&&<p className="inline-note">El dinero sale hoy de la caja y el gasto queda en «Por asociar» hasta que indique el trabajo.</p>}
      {split&&<ExpenseDestinations lines={lines} onChange={next=>{setLines(next.length>1?next:[]);if(next.length===1)setOrderId(next[0].orderId);}} total={amount}/>}
      {single&&!budget&&!budgetError&&<p role="status" className="field-hint">Consultando el presupuesto…</p>}
      {budgetError&&<p role="alert" className="form-error">{budgetError} <Button type="button" variant="outline" size="sm" onClick={reload}>Reintentar</Button></p>}
      {single&&budget&&<ExpenseRelation name="relation" budget={budget} choice={choice} onChoice={choose} price={price} onPrice={setPrice}/>}
      <label className="form-field"><span>Concepto</span><input required maxLength={2000} value={concept} onChange={event=>setConcept(event.target.value)}/></label>
      <PaymentFields payment={payment} credit={single} methodLabel="¿Cómo se pagó?" accountLabel="¿De dónde salió?"/>
      {credit&&<div className={styles.credit}><label className="form-field"><span>Proveedor</span><input required maxLength={200} value={supplier} onChange={event=>setSupplier(event.target.value)}/></label>
        <label className="form-field"><span>Abono de hoy (opcional)</span><input type="number" inputMode="decimal" min="0.01" step="0.01" value={deposit} onChange={event=>setDeposit(event.target.value)}/></label>
        {deposit.trim()&&<><MethodSelect label="Medio del abono" value={depositMethod} onChange={next=>{setDepositMethod(next);setDepositPick(null);}}/>
          <AccountSelect key={depositMethod} label="Cuenta del abono" value={depositAccount} accounts={payment.accounts} onChange={setDepositPick} method={depositMethod}/>
          <CashBoxNotice method={depositMethod} account={depositAccount}/></>}
        <p className="field-hint">El costo cuenta desde hoy en el trabajo. De la caja solo sale lo que abone; el resto queda por pagar al proveedor.</p></div>}
      {delivered&&<label className="form-field"><span>Motivo (el trabajo ya se entregó)</span><input name="reason" required maxLength={2000}/></label>}
      <Disclosure label="Más opciones" hint={category.trim()||defaultCategory||undefined}><div className="operation-form">
        <div className="form-grid"><label className="form-field"><span>Categoría</span><input value={category} placeholder={defaultCategory} maxLength={200} onChange={event=>setCategory(event.target.value)}/></label>
          <label className="form-field"><span>Comprobante</span><input name="support" maxLength={200} placeholder="Número de factura o recibo"/></label></div>
        {workshop&&!later&&!split&&!credit&&<Button type="button" variant="outline" onClick={()=>setLines(addExpenseLine([{orderId,amount}],amount))}><Plus size={15}/>Repartir entre varios trabajos</Button>}
      </div></Disclosure>
      {(validation||error)&&<p className="form-error" role="alert">{validation||error}</p>}
      <div className="form-footer"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={incomplete}>{busy?'Guardando…':'Guardar gasto'}</Button></div>
    </fieldset></form>
  </DialogContent></Dialog>;
}
