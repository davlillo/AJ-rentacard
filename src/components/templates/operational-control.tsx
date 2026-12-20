'use client';
import {useEffect,useRef,useState} from 'react';
import {useBusiness} from '@/hooks/use-business';
import {PageHeading} from '@/components/molecules/page-heading';
import {Button} from '@/components/ui/button';
import {ConfiguracionScreen} from './configuracion-screen';
import {loadControl,administrationCommand,optionalCommand,reportDeliveryCommand,budgetPosition,type AdministrationUser,type OperatingBudget,type IntegrationEvent,type ReportJob,type BudgetPosition} from '@/lib/supabase/control';
import {loadInventory,type PurchaseOrder} from '@/lib/supabase/inventory';
import {localToday} from '@/lib/supabase/billing';
import {money} from '@/controladores/finanzas';

const roleOptions=[{value:'owner',label:'Gerencia'},{value:'admin',label:'Administración'},{value:'reception',label:'Recepción'},{value:'technician',label:'Técnico'},{value:'accountant',label:'Contabilidad'}];
const roleName=(role:string)=>roleOptions.find(option=>option.value===role)?.label??role;

type Field={name:string;label:string;type?:string;value?:string;optional?:boolean;options?:{value:string;label:string}[]};
function ControlForm({title,fields,submitLabel,onSubmit,busy}:{title:string;fields:Field[];submitLabel:string;onSubmit:(values:Record<string,string>)=>void;busy:boolean}){
  return <details className="panel p-5 mt-4"><summary>{title}</summary><form className="operation-form" onSubmit={event=>{event.preventDefault();onSubmit(Object.fromEntries(new FormData(event.currentTarget)) as Record<string,string>);}}>
    {fields.map(field=><label className="form-field" key={field.name}><span>{field.label}</span>
      {field.options?<select aria-label={field.label} name={field.name} required={!field.optional} defaultValue={field.value}>{field.options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select>:
        field.type==='textarea'?<textarea name={field.name} required={!field.optional} defaultValue={field.value}/>:
          <input name={field.name} type={field.type??'text'} step={field.type==='number'?'0.01':undefined} required={!field.optional} defaultValue={field.value}/>}
    </label>)}<Button type="submit" disabled={busy}>{submitLabel}</Button>
  </form></details>;
}
export function ControlScreen(){const {source}=useBusiness();return source==='supabase'?<ControlWorkspace/>:<ConfiguracionScreen/>;}
function ControlWorkspace(){
  const {data,refresh}=useBusiness();const [users,setUsers]=useState<AdministrationUser[]>([]);const [budgets,setBudgets]=useState<OperatingBudget[]>([]);
  const [events,setEvents]=useState<IntegrationEvent[]>([]);const [jobs,setJobs]=useState<ReportJob[]>([]);const [purchases,setPurchases]=useState<PurchaseOrder[]>([]);
  const [position,setPosition]=useState<BudgetPosition|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const sending=useRef(false);const attempt=useRef<{body:string;key:string}|null>(null);
  async function reload(){const result=await loadControl();setUsers(result.users);setBudgets(result.budgets);setEvents(result.events);setJobs(result.jobs);setPurchases((await loadInventory()).purchases);}
  useEffect(()=>{void reload().catch(error=>setError(error.message));},[]);
  async function run(action:()=>Promise<void>){if(sending.current)return;sending.current=true;setBusy(true);setError('');try{await action();}catch(error){setError((error as Error).message);}finally{sending.current=false;setBusy(false);}}
  async function submit(area:'admin'|'optional'|'delivery',command:string,payload:Record<string,unknown>){
    const body=JSON.stringify({area,command,payload});if(attempt.current?.body!==body)attempt.current={body,key:crypto.randomUUID()};
    await(area==='admin'?administrationCommand:area==='optional'?optionalCommand:reportDeliveryCommand)(command,payload,attempt.current.key);
    await reload();await refresh();attempt.current=null;
  }
  const userOptions=users.map(u=>({value:u.id,label:`${u.email} · ${u.roles.map(roleName).join(', ')||'sin permisos'}`}));
  const vehicleOptions=data.vehicles.map(v=>({value:v.id,label:v.plate}));
  const budgetOptions=budgets.map(b=>({value:b.id,label:b.name}));
  const purchaseOptions=purchases.map(p=>({value:p.id,label:p.supplier}));
  return <><PageHeading title="Configuración"
    description="Permisos del equipo, reportes por correo y límites de gasto. Solo para gerencia."/>
    <ControlForm title="Dar o quitar permisos" busy={busy} submitLabel="Guardar permiso" fields={[
      {name:'userId',label:'Persona',options:userOptions},{name:'command',label:'Acción',options:[{value:'grant_role',label:'Dar permiso'},{value:'revoke_role',label:'Quitar permiso'}]},
      {name:'role',label:'Permiso',options:roleOptions},{name:'reason',label:'Motivo'}
    ]} onSubmit={({command,...values})=>{void run(async()=>{await submit('admin',command,values);});}}/>
    <ControlForm title="Crear área de gasto" busy={busy} submitLabel="Guardar área" fields={[
      {name:'id',label:'Código del área'},{name:'name',label:'Nombre del área'},{name:'reason',label:'Motivo'}
    ]} onSubmit={values=>{void run(async()=>{await submit('admin','cost_center',values);});}}/>
    <ControlForm title="Programar un reporte por correo" busy={busy} submitLabel="Guardar programación" fields={[
      {name:'recipientId',label:'Quién lo recibe',options:userOptions},{name:'vehicleId',label:'Vehículo',options:vehicleOptions},
      {name:'from',label:'Contar desde',type:'date',value:localToday()},{name:'nextOn',label:'Primer envío',type:'date',value:localToday()},
      {name:'everyDays',label:'Cada cuántos días',type:'number',value:'7'}
    ]} onSubmit={values=>{void run(async()=>{await submit('delivery','schedule',values);});}}/>
    <div className="panel p-5 mt-4"><Button disabled={busy} onClick={()=>{void run(async()=>{await submit('delivery','prepare',{runDate:localToday()});});}}>Preparar los reportes de hoy</Button>
      <p className="field-hint mt-3">Deja listos los reportes que ya tocaba enviar.</p>
      {jobs.map(job=><p key={job.id} className="mt-3">{job.cutoff} · {job.recipient_email} · <strong>{job.state}</strong></p>)}
    </div>
    <ControlForm title="Crear límite de gasto" busy={busy} submitLabel="Guardar límite" fields={[
      {name:'name',label:'Nombre del límite'},{name:'area',label:'Área'},{name:'category',label:'Categoría'},
      {name:'startsOn',label:'Desde',type:'date',value:localToday()},{name:'endsOn',label:'Hasta',type:'date',value:localToday()},
      {name:'authorized',label:'Importe máximo (USD)',type:'number'}
    ]} onSubmit={values=>{void run(async()=>{await submit('optional','budget',values);});}}/>
    <ControlForm title="Asociar una compra a un límite" busy={busy} submitLabel="Asociar compra" fields={[
      {name:'budgetId',label:'Límite',options:budgetOptions},{name:'purchaseId',label:'Compra',options:purchaseOptions}
    ]} onSubmit={values=>{void run(async()=>{await submit('optional','link_purchase',values);});}}/>
    <ControlForm title="Asociar un gasto a un límite" busy={busy} submitLabel="Asociar gasto" fields={[
      {name:'budgetId',label:'Límite',options:budgetOptions},{name:'expenseId',label:'Gasto',options:data.movements.filter(m=>m.type==='Egreso').map(m=>({value:m.id,label:`${m.date} · ${m.concept} · ${money(m.amount)}`}))},
      {name:'purchaseId',label:'Compra que paga este gasto',optional:true,options:[{value:'',label:'Ninguna'},...purchaseOptions]},
      {name:'reason',label:'Motivo'}
    ]} onSubmit={values=>{void run(async()=>{await submit('optional','link_expense',{...values,purchaseId:values.purchaseId||null});});}}/>
    <ControlForm title="Ver cuánto queda de un límite" busy={busy} submitLabel="Ver disponible" fields={[
      {name:'budgetId',label:'Límite',options:budgetOptions},{name:'cutoff',label:'Hasta',type:'date',value:localToday()}
    ]} onSubmit={values=>{void run(async()=>{setPosition(await budgetPosition(values.budgetId,values.cutoff));});}}/>
    {position&&<div className="panel p-5 mt-4"><p>Límite {money(position.authorized)} · Pedido {money(position.committed)} · Gastado {money(position.executed)} · Disponible {money(position.available)}</p>
      {position.sources.map(source=><p key={source.id}>{source.kind} · {money(source.amount)}</p>)}</div>}
    <ControlForm title="Recibir un gasto de otro sistema" busy={busy} submitLabel="Guardar gasto recibido" fields={[
      {name:'source',label:'Sistema de origen'},{name:'externalId',label:'Número en el otro sistema'},
      {name:'event',label:'Datos del gasto (formato JSON)',type:'textarea'}
    ]} onSubmit={values=>{void run(async()=>{await submit('optional','enqueue',{...values,event:JSON.parse(values.event)});});}}/>
    <section className="panel p-5 mt-4"><h2 className="font-semibold">Gastos recibidos de otros sistemas</h2><p className="field-hint">Cada gasto recibido se registra al procesarlo.</p>
      {events.map(event=><article key={event.id} className="inline-note mt-3"><p>{event.source} / {event.external_id} · {event.state} · intentos {event.attempts}</p>
        <small>{event.last_error??(event.result?'Gasto registrado':'Sin procesar')}</small><Button variant="outline" className="mt-2" disabled={busy} onClick={()=>{void run(async()=>{await submit('optional','process',{eventId:event.id});});}}>Procesar</Button>
      </article>)}
    </section>{error&&<p className="form-error mt-4" role="alert">{error}</p>}
  </>;
}
