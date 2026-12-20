'use client';
import {useEffect,useRef,useState} from 'react';
import {useBusiness} from '@/hooks/use-business';
import {documentConcept,shortDay} from '@/controladores/document-concept';
import {PageHeading} from '@/components/molecules/page-heading';
import {Button} from '@/components/ui/button';
import {ReportesScreen} from './reportes-screen';
import {money} from '@/controladores/finanzas';
import {folio} from '@/controladores/folios';
import {commissionCommand,loadCommissions,vehicleContribution,type CommissionRule,type CommissionEntry,type VehicleContribution} from '@/lib/supabase/management';
import {loadBilling,localToday,type Receivable} from '@/lib/supabase/billing';
import {loadCalendar,type Reservation} from '@/lib/supabase/reservations';
import {AdaptiveTable} from '@/components/organisms/adaptive-table';

export function ReportsScreen(){const {source}=useBusiness();return source==='supabase'?<ReportsWorkspace/>:<ReportesScreen/>;}
function ReportsWorkspace(){
  const {data,can}=useBusiness();const [report,setReport]=useState<VehicleContribution|null>(null);const [rules,setRules]=useState<CommissionRule[]>([]);
  const [entries,setEntries]=useState<CommissionEntry[]>([]);const [bookings,setBookings]=useState<Reservation[]>([]);const [documents,setDocuments]=useState<Receivable[]>([]);
  const [error,setError]=useState('');const [busy,setBusy]=useState(false);const sending=useRef(false);const attempt=useRef<{body:string;key:string}|null>(null);
  async function reload(){const loaded=await loadCommissions();setRules(loaded.rules);setEntries(loaded.entries);setDocuments((await loadBilling(localToday())).documents);if(can('orders.read'))setBookings((await loadCalendar()).reservations);}
  useEffect(()=>{void reload().catch(error=>setError(error.message));},[]);
  async function run(action:()=>Promise<void>){if(sending.current)return;sending.current=true;setBusy(true);setError('');try{await action();}catch(error){setError((error as Error).message);}finally{sending.current=false;setBusy(false);}}
  async function submit(command:'rule'|'calculate'|'eligibility',payload:Record<string,unknown>){const body=JSON.stringify({command,payload});if(attempt.current?.body!==body)attempt.current={body,key:crypto.randomUUID()};await commissionCommand(command,payload,attempt.current.key);await reload();attempt.current=null;}
  const rentalName=(id:string)=>{const booking=bookings.find(b=>b.id===id);return booking?`${folio('ALQ',booking.folio_number)} · ${booking.customer_snapshot.name}`:'Alquiler';};
  return <><PageHeading title="Ganancia por vehículo y comisiones"
    description="Lo emitido a clientes menos los gastos de cada vehículo, y las comisiones de venta."/>
    <form className="panel p-5 operation-form" onSubmit={event=>{event.preventDefault();const f=new FormData(event.currentTarget);void run(async()=>setReport(await vehicleContribution(String(f.get('vehicleId')),String(f.get('from')),String(f.get('cutoff')))));}}>
      <label className="form-field"><span>Vehículo</span><select aria-label="Vehículo" name="vehicleId" required>{data.vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} · {v.brand} {v.model}</option>)}</select></label>
      <div className="form-grid"><label className="form-field"><span>Desde</span><input name="from" type="date" required defaultValue={localToday().slice(0,8)+'01'}/></label>
        <label className="form-field"><span>Hasta</span><input name="cutoff" type="date" required defaultValue={localToday()}/></label></div>
      <Button type="submit" disabled={busy}>Calcular ganancia</Button>
    </form>
    {report&&<section className="panel p-5 mt-5"><h2 className="font-semibold">{report.plate} · Ganancia directa {money(report.contribution)}</h2>
      <p>Emitido {money(report.billedIncome)} − gastos {money(report.actualDirectCost)}</p><small>Del {report.from} al {report.cutoff}</small>
      <div className="table-scroll mt-4"><AdaptiveTable><thead><tr><th>Tipo</th><th>Concepto</th><th>Fecha</th><th>Importe</th></tr></thead><tbody>
        {[...report.income.map(r=>({...r,kind:'Emitido al cliente'})),...report.costs.map(r=>({...r,kind:'Gasto'}))].map(r=><tr key={r.id}><td>{r.kind}</td><td>{r.description}</td><td>{shortDay(r.date)}</td><td>{money(r.amount)}</td></tr>)}
      </tbody></AdaptiveTable></div></section>}
    <section className="panel p-5 mt-5"><h2 className="font-semibold">Comisiones por alquiler</h2><p className="field-hint">Se calculan sobre lo cobrado. Si se devuelve dinero al cliente, la comisión se ajusta.</p>
      <details className="mt-4"><summary>Nueva tasa de comisión</summary><form className="operation-form" onSubmit={event=>{event.preventDefault();const f=new FormData(event.currentTarget);
        void run(async()=>{await submit('rule',{code:String(f.get('code')),rate:(Number(f.get('rate'))/100).toFixed(6),validFrom:String(f.get('validFrom')),validUntil:String(f.get('validUntil'))});});
      }}><label className="form-field"><span>Nombre de la tasa</span><input name="code" required/></label><label className="form-field"><span>Tasa de comisión (%)</span><input name="rate" type="number" min="0" max="100" step="0.0001" required/></label>
        <label className="form-field"><span>Vigente desde</span><input name="validFrom" type="date" required/></label><label className="form-field"><span>Vigente hasta</span><input name="validUntil" type="date" required/></label>
        <Button type="submit" disabled={busy}>Guardar tasa</Button>
      </form></details>
      <details className="mt-4"><summary>Decidir si un cobro paga comisión</summary><form className="operation-form" onSubmit={event=>{event.preventDefault();const f=new FormData(event.currentTarget);
        void run(async()=>{await submit('eligibility',{documentId:String(f.get('documentId')),eligible:f.get('eligible')==='on',reason:String(f.get('reason'))});});
      }}><label className="form-field"><span>Importe emitido</span><select aria-label="Importe emitido" name="documentId" required>{documents.map(d=><option key={d.id} value={d.id}>{folio('CAR',d.folio_number)} · {documentConcept(d.description)}</option>)}</select></label>
        <label><input name="eligible" type="checkbox"/> Este cobro paga comisión</label><label className="form-field"><span>Motivo</span><input name="reason" required/></label><Button type="submit" disabled={busy}>Guardar decisión</Button>
      </form></details>
      <form className="operation-form mt-4" onSubmit={event=>{event.preventDefault();const f=new FormData(event.currentTarget);void run(async()=>{await submit('calculate',{reservationId:String(f.get('reservationId')),ruleId:String(f.get('ruleId')),cutoff:String(f.get('cutoff'))});});}}>
        <label className="form-field"><span>Alquiler</span><select aria-label="Alquiler" name="reservationId" required>{bookings.map(b=><option key={b.id} value={b.id}>{folio('ALQ',b.folio_number)} · {b.customer_snapshot.name}</option>)}</select></label>
        <label className="form-field"><span>Tasa</span><select aria-label="Tasa" name="ruleId" required>{rules.map(r=><option key={r.id} value={r.id}>{r.code} · {Number((r.rate*100).toFixed(4))}%</option>)}</select></label>
        <label className="form-field"><span>Calcular hasta</span><input name="cutoff" type="date" defaultValue={localToday()} required/></label>{!rules.length&&<p className="field-hint">Primero guarde una tasa en «Nueva tasa de comisión».</p>}<Button type="submit" disabled={busy||!rules.length||!bookings.length}>Calcular comisión</Button>
      </form>
      <div className="table-scroll mt-5"><AdaptiveTable><thead><tr><th>Alquiler</th><th>Hasta</th><th>Cobrado</th><th>Comisión</th></tr></thead><tbody>{entries.map(e=><tr key={e.id}><td>{rentalName(e.reservation_id)}</td><td>{e.cutoff}</td><td>{money(e.eligible_base)}</td><td>{money(e.amount)}</td></tr>)}</tbody></AdaptiveTable></div>
    </section>{error&&<p className="form-error mt-4" role="alert">{error}</p>}
  </>;
}
