'use client';
import {releasableFromWorkshop} from '@/controladores/fleet-status';
import {WorkshopVehicleRelease} from '@/components/organisms/workshop-vehicle-release';
import {jobState,jobStateTone} from '@/controladores/job-state';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {Plus,RefreshCw} from 'lucide-react';
import {Badge} from '@/components/atoms/badge';
import {useBusiness} from '@/hooks/use-business';
import {PageHeading} from '@/components/molecules/page-heading';
import {Button} from '@/components/ui/button';
import {VehicleImage} from '@/components/organisms/vehicle-image';
import {RegistryDetails} from '@/components/organisms/registry-details';
import {WorkshopStageProgress} from '@/components/organisms/workshop-stage-progress';
import {BudgetExecutionPanel,BudgetSnapshot} from '@/components/organisms/budget-execution';
import {WorkshopDeliveryReview} from '@/components/organisms/workshop-delivery';
import {WorkshopCollections} from '@/components/organisms/workshop-collections';
import {CaseQuotes} from '@/components/organisms/case-quotes';
import {BudgetEditor,type BudgetEditorSeed} from '@/components/templates/operational-estimates';
import {workshopPipeline,resolvedSection,workshopMoney,workshopNextStep,workshopSection,type WorkshopSection} from '@/controladores/workshop-pipeline';
import {workshopCollectionState} from '@/controladores/workshop-money-language';
import {stageAdvance,typingInFolio} from '@/controladores/stage-advance';
import {money} from '@/controladores/finanzas';
import {folio} from '@/controladores/folios';
import {clarityLabels,RE_APPROVAL_NOTICE,needsClientApproval} from '@/controladores/budget-clarity';
import {executeTaskCommand,normalizeResponsibleName,responsibleNameMaxLength,responsibleNameMigrationMessage,workshopAssignees,
  type WorkshopAssignee} from '@/lib/supabase/tasks';
import {vehicleHref,type CaseFile,type CaseOrder} from '@/lib/supabase/cases';
import styles from './workshop-case-screen.module.css';
import {Disclosure} from '@/components/organisms/disclosure';
import {TaskBoard} from '@/components/organisms/task-board';
import {WorkCompletion} from '@/components/organisms/work-completion';


export function WorkshopCaseScreen({file,job,onChange:onReload,receptionSlot,filesSlot,error}:{
  file:CaseFile;job:CaseOrder;onChange:()=>Promise<void>;receptionSlot:ReactNode;filesSlot:ReactNode;error?:string;
}){
  const {data,can,toast,open}=useBusiness();
  const requested=useSearchParams().get('seccion');
  const [section,setSection]=useState<WorkshopSection>(()=>resolvedSection(workshopSection(requested),job));
  const [refreshing,setRefreshing]=useState(false);const [refreshError,setRefreshError]=useState('');
  // The budget editor opens inline, in place, without leaving the folio.
  const [seed,setSeed]=useState<BudgetEditorSeed|null>(null);
  useEffect(()=>{setSection(resolvedSection(workshopSection(requested),job));},[requested]);
  const financial=file.financialAccess&&can('expenses.read');
  const pipeline=workshopPipeline(file,job,financial);const amounts=financial?workshopMoney(file,job.id):null;
  // The step before and after the open stage: navigation only, never a saved state.
  // After a successful action the folio moves to the stage that now applies and says so.
  // The circles stay as navigation and a manual pick is respected until the next action.
  // `waiting`: the case read that follows an action can be superseded by the shared refresh, so the new
  // stage may arrive one render later. The action stays pending until the stage changes or the operator picks one.
  const waiting=useRef(false);
  const [actionReload,setActionReload]=useState(0);const [advanceNotice,setAdvanceNotice]=useState('');
  const sequence=useRef(0);const manualAt=useRef(0);const actionAt=useRef(0);
  // `undefined` = not observed yet: the first render is a load, never an advance.
  const previousCurrent=useRef<WorkshopSection|null|undefined>(undefined);const pipelineRef=useRef(pipeline);
  const folioRef=useRef<HTMLDivElement>(null);
  pipelineRef.current=pipeline;
  function sectionLabel(key:WorkshopSection):string{
    return pipeline.stages.find(stage=>stage.key===key)?.label
      ??(key==='summary'?'Resumen':key==='documents'?'Fotos y documentos':key);
  }
  // Every caller of this reload runs it after its own command succeeded: that reload is
  // the only trigger of the automatic advance. The manual refresh uses the plain one.
  const onChange=useCallback(async()=>{
    actionAt.current=++sequence.current;previousCurrent.current=pipelineRef.current.current;
    await onReload();waiting.current=true;setActionReload(value=>value+1);
  },[onReload]);
  // Only a completed action reload may move the view; defer while a folio field has focus.
  useEffect(()=>{
    const observed=previousCurrent.current;
    if(observed===undefined){previousCurrent.current=pipeline.current;return;}
    if(actionReload===0)return;
    if(!waiting.current)return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const advance=()=>{
      const decision=stageAdvance({previous:observed,current:pipeline.current,confirmed:true,
        dirty:typingInFolio(folioRef.current),manual:manualAt.current>actionAt.current});
      if(decision.reason==='form-dirty'||decision.reason==='unchanged')return;
      waiting.current=false;
      previousCurrent.current=pipeline.current;
      if(decision.advance&&decision.stage){
        setSection(decision.stage);setAdvanceNotice(`Guardado. Sigue: ${sectionLabel(decision.stage)}`);
      }
    };
    const root=folioRef.current;
    const onFocusOut=()=>{timer=setTimeout(advance,0);};
    advance();
    root?.addEventListener('focusout',onFocusOut);
    return()=>{root?.removeEventListener('focusout',onFocusOut);if(timer)clearTimeout(timer);};
  },[actionReload,pipeline.current]);
  // The price that governs the job is the approved scope; a newer draft never replaces it.
  const approvedScope=pipeline.approved?Number(pipeline.approved.snapshot.total):null;
  const pendingScope=pipeline.approved&&pipeline.latest&&pipeline.latest.id!==pipeline.approved.id?
    Number(pipeline.latest.snapshot.total):null;
  const scopeQuote=pipeline.approved??amounts?.quote;
  const scopePrice=approvedScope??amounts?.quoted??null;
  // The approval decision is registered when the active scope is the approved
  // revision itself; only then does the issuance of the importe make sense.
  const decided=!!pipeline.approved&&!!pipeline.latest&&pipeline.latest.id===pipeline.approved.id;
  const scopeNote=approvedScope!==null?`Aprobado · versión ${pipeline.approved!.revision}`:
    amounts?.quote?`Versión ${amounts.quote.revision} · ${amounts.quote.status}`:'';
  const car=file.vehicle;const nextStage=pipeline.current;
  const cover=file.files.filter(item=>item.mime.startsWith('image/')&&!item.financial).sort((a,b)=>
    Number(b.purpose==='Vehículo')-Number(a.purpose==='Vehículo')||b.created_at.localeCompare(a.created_at))[0]?.id
    ??data.vehicles.find(vehicle=>vehicle.id===car.id)?.primaryPhotoId;
  const releasable=releasableFromWorkshop(car,data.orders);
  function select(next:WorkshopSection){manualAt.current=++sequence.current;setAdvanceNotice('');setSection(next);}
  // One editor seed for the first quote and for editing an existing draft: the same
  // canonical save, the same parent revision and the same re-approval notice.
  function startEditor(){
    const latest=pipeline.latest;
    setSeed({
      lines:latest?latest.snapshot.lines.map(line=>({description:line.description,kind:line.kind,
        quantity:String(line.quantity),unitPrice:String(line.unitPrice),unitCost:line.unitCost===null?'':String(line.unitCost)})):
        [{description:'',kind:'Material',quantity:'1',unitPrice:'',unitCost:''}],
      discount:String(latest?.snapshot.discount??0),parentId:latest?.id??null});
  }
  async function savedBudget(){setSeed(null);await onChange();}
  const restricted=['budget','approval','collections'].includes(section)&&!financial;
  // While the client has not decided, the later stages say why they cannot move on and where to decide.
  const awaitingDecision=!job.internal_job&&pipeline.current==='approval'&&['work','collections','delivery'].includes(section);
  return <div className={`vehicle-case ${styles.screen}`} data-testid="workshop-case" ref={folioRef}>
    <nav aria-label="Ubicación del expediente" className="mb-5"><Link href="/taller">Taller</Link> / {folio('OT',job.id)} / <Link href={vehicleHref(car.id)}>Ver vehículo</Link></nav>
    <PageHeading title={<>{job.service} <Badge tone={jobStateTone(jobState(job))}>{jobState(job)}</Badge></>}
      description={[`${car.brand} ${car.model}`,car.plate,job.internal_job?'Mantenimiento interno':data.customers.find(customer=>customer.id===job.customer_id)?.name].filter(Boolean).join(' · ')}
      actions={<><Button variant="outline" size="icon" aria-label="Actualizar expediente" title="Actualizar" disabled={refreshing} onClick={()=>{
        setRefreshing(true);setRefreshError('');void onReload().then(()=>toast('Expediente actualizado.'))
          .catch(error=>setRefreshError(error.message)).finally(()=>setRefreshing(false));
      }}><RefreshCw size={16} className={refreshing?'animate-spin':''}/></Button>
        {financial&&can('expenses.write')&&section!=='work'&&<Button variant="outline" onClick={()=>open('gasto',job.id)}><Plus size={16}/>Registrar gasto</Button>}</>}/>
    <WorkshopStageProgress pipeline={pipeline} onSelect={select} selected={section}
      utilities={[{key:'summary',label:'Resumen',place:'start'},{key:'documents',label:'Fotos y documentos',place:'end'}]}/>
    {advanceNotice&&<p className={styles.advanceNotice} role="status">{advanceNotice}</p>}
    {awaitingDecision&&<p className={styles.blocker} role="status"><strong>Falta la decisión del cliente.</strong>
      {' '}{pipeline.latest?`${folio('PRE',pipeline.latest.folio_number)} · Versión ${pipeline.latest.revision} espera aprobación o rechazo.`:'El presupuesto espera aprobación o rechazo.'}
      {' '}<button type="button" className="text-link" onClick={()=>select('approval')}>Registrar decisión →</button></p>}
    {restricted?<p className="inline-note">Información financiera restringida. Puede continuar con el diagnóstico autorizado.</p>:<>
      {section==='summary'&&<section className="panel p-5">
        <div className="case-overview"><VehicleImage vehicleId={car.id} plate={car.plate} fileId={cover} size="detail" editable onChange={onChange}/>
          <div className={styles.next}><strong>{pipeline.current?'Qué sigue':'Trabajo entregado'}</strong>
            <p>{nextStage?workshopNextStep[nextStage].text:releasable?'Falta dejar el vehículo disponible para alquilarlo.':'No queda nada pendiente.'}</p>
            {!nextStage&&releasable&&<div className={styles.nextActions}><Button onClick={()=>select('delivery')}>Dejar disponible</Button></div>}
            {nextStage&&<div className={styles.nextActions}><Button onClick={()=>select(nextStage)}>{workshopNextStep[nextStage].action}</Button>
              {nextStage==='diagnosis'&&financial&&!job.internal_job&&!pipeline.latest&&<Button variant="outline" onClick={()=>select('budget')}>Hacer el presupuesto</Button>}</div>}</div>
        </div>
        {financial&&<section className={styles.money}><h2>{job.internal_job?'Costos':'Costos y ganancia'}</h2><BudgetSnapshot orderId={job.id}/></section>}
        {amounts&&<section className={styles.money} aria-label="Importes de este trabajo"><h2>{job.internal_job?'Importes de este trabajo':'Cobro al cliente'}</h2>
          <dl>
            {!job.internal_job&&<><div><dt>Precio acordado</dt><dd>{scopePrice===null?'Sin presupuesto':money(scopePrice)}</dd>{scopeNote&&<small>{scopeNote}</small>}</div>
              <div><dt>Emitido al cliente</dt><dd>{money(amounts.charged)}</dd></div>
              <div><dt>Cobrado</dt><dd>{money(amounts.paid)}</dd></div>
              <div><dt>Por cobrar</dt><dd>{money(Math.round((amounts.balance+amounts.unbilled)*100)/100)}</dd>{amounts.unbilled>0&&<small>Falta emitir {money(amounts.unbilled)}</small>}</div>
            </>}
            {job.internal_job&&<div><dt>Costo presupuestado</dt><dd>{scopeQuote?money(scopeQuote.snapshot.cost):'Sin estimación'}</dd><small>{scopeNote}</small></div>}
          </dl>
          {pendingScope&&<p className="field-hint mt-3">Revisión pendiente de decisión · {money(pendingScope)}: no cambia lo acordado ni lo que se cobra.</p>}
          {/* One closing line for each kind of job: the internal one says where its costs are
              reviewed, the customer one how the collection stands. Both end in the same link. */}
          <p>{job.internal_job
            ?'Los costos del taller y sus pagos al proveedor se revisan en la etapa «Trabajo». '
            :`${amounts.deliveredWithBalance?'Entregado con saldo pendiente':workshopCollectionState(amounts.collectionState)}. `}
            <button type="button" className="text-link" onClick={()=>select(job.internal_job?'work':'collections')}>{job.internal_job?'Ver costos del trabajo →':'Ver cobros del trabajo →'}</button></p>
        </section>}
        <Disclosure className="mt-5" label="Datos del vehículo y la recepción" hint="Titular, línea, kilometraje y pendientes">
          <dl className="detail-list"><div><dt>Vehículo</dt><dd>{car.brand} {car.model} · {car.year} · {car.plate}</dd></div>
            <div><dt>Cliente / destino</dt><dd>{job.internal_job?'Mantenimiento interno':data.customers.find(customer=>customer.id===job.customer_id)?.name??'Sin acceso al cliente'}</dd></div>
            <div><dt>Titular registral</dt><dd>{car.registered_holder||'Pendiente de registrar'}</dd></div>
            <div><dt>Línea comercial</dt><dd>{car.commercial_line||'Sin clasificar'}</dd></div>
            <div><dt>Kilometraje actual</dt><dd>{car.unverified_fields?.includes('km')?'Por confirmar':`${car.km.toLocaleString()} km`}</dd></div>
            <div><dt>Recepción física</dt><dd>{job.status==='Presupuesto'?'Aún no se ha recibido':new Date(job.occurred_at).toLocaleString('es-SV',{timeZone:'America/El_Salvador'})}</dd></div>
            <div><dt>Datos de recepción pendientes</dt><dd>{job.pending_fields.join(', ')||'Ninguno'}</dd></div>
          </dl>
          {can('vehicles.write')&&<RegistryDetails vehicle={car} onChange={onChange}/>}
        </Disclosure>
        {!financial&&<p className="inline-note mt-5">Información financiera restringida.</p>}
      </section>}
      {section==='diagnosis'&&<>{job.status==='Presupuesto'&&<p className="inline-note mb-4">Solo se ha presupuestado: el vehículo todavía no ha ingresado al taller.</p>}
        {receptionSlot}
        <section className="panel p-5 mt-5"><h2 className="font-semibold">Responsable y diagnóstico</h2>
          <JobResponsible orderId={job.id}/>
          <p className="field-hint mt-3">El diagnóstico puede registrarse antes de la aprobación del presupuesto.</p>
        </section></>}
      {section==='budget'&&<section className="panel p-5"><h2 className="font-semibold">Costos y presupuesto</h2>
                {pipeline.latest?<BudgetVersionSummary quote={pipeline.latest} seed={seed}/>
          :<p className="field-hint mt-2">{workshopNextStep.budget.text}</p>}
        {!seed&&<div className="mt-4"><Button variant={pipeline.latest?'outline':undefined} disabled={!can('expenses.write')} onClick={()=>startEditor()}>{pipeline.latest?'Cambiar el presupuesto':'Crear el presupuesto del trabajo'}</Button></div>}
        {!seed&&pipeline.latest&&<div className="mt-5"><BudgetExecutionPanel orderId={job.id} file={file} onChange={onReload}/></div>}
        {seed&&<div className={styles.inlineEditor}><BudgetEditor orderId={job.id} seed={seed} caseFile={file} onChange={onChange} onSaved={savedBudget} onClosed={()=>setSeed(null)}/></div>}
      </section>}
      {section==='approval'&&<section className="panel p-5"><h2 className="font-semibold mb-4">Aprobación del cliente</h2>
        {decided&&!job.internal_job&&job.status!=='Entregado'&&<p className="inline-note mb-4">Decisión registrada. El importe a cobrar se emite en la etapa Cobros.{' '}
          <button type="button" className="text-link" onClick={()=>select('collections')}>Ir a Cobros →</button></p>}
        {pipeline.latest?<CaseQuotes file={file} job={job} onChange={onChange}/>
          :<><p className="field-hint">Todavía no hay un presupuesto que el cliente pueda decidir.</p>
            <div className="mt-4"><Button onClick={()=>{select('budget');startEditor();}}>Crear el presupuesto del trabajo</Button></div></>}
      </section>}
      {section==='work'&&<section className="panel p-5">
        <WorkCompletion job={job} onChange={onChange}/>
        {job.internal_job&&financial&&pipeline.latest?.status==='Borrador'&&<div className="mb-5"><CaseQuotes file={file} job={job} onChange={onChange}/></div>}
        {financial&&<BudgetExecutionPanel orderId={job.id} file={file} onChange={onReload}/>}
        <div className="mt-5"><h2 className={styles.sectionTitle}>Tareas</h2>
          {can('tasks.read')?<TaskBoard orderId={job.id}/>:<p className="field-hint">La consulta de tareas requiere autorización.</p>}</div>
      </section>}
      {section==='collections'&&financial&&!job.internal_job&&<section className="panel p-5" aria-label="Cobros de este trabajo">
        <h2 className={styles.sectionTitle}>Cobros de este trabajo</h2>
        <WorkshopCollections file={file} job={job} onChange={onChange} onDecide={()=>select('approval')}/>
      </section>}
      {section==='delivery'&&<section className="panel p-5"><h2 className={styles.sectionTitle}>Entrega del vehículo</h2>
        {car.in_rental_fleet&&job.status!=='Entregado'&&<p className="field-hint mb-4">Vehículo de la flota: después de entregar se revisa aquí mismo para volver a alquilarlo.</p>}
        {releasable&&<div className="mb-5"><WorkshopVehicleRelease vehicle={car} onChange={onChange}/></div>}
        {financial&&can('expenses.write')?<WorkshopDeliveryReview orderId={job.id} onChange={onChange}
          quoteLabels={Object.fromEntries((file.quotes??[]).map(quote=>[quote.id,`${folio('PRE',quote.folio_number)} · Versión ${quote.revision}`]))}/>:<p>La revisión final requiere autorización financiera. Estado del trabajo: {jobState(job)}.</p>}
      </section>}
      {section==='documents'&&filesSlot}
    </>}
    {(error||refreshError)&&<p role="alert" className="form-error mt-4">{error||refreshError}</p>}
  </div>;
}

// The version numbers of the stage stay visible while the editor works: the operator
// has to know which revision is being replaced before writing a new one.
function BudgetVersionSummary({quote,seed}:{quote:NonNullable<ReturnType<typeof workshopPipeline>['latest']>;seed:BudgetEditorSeed|null}){
  const total=quote.snapshot.total;
  const reApproval=needsClientApproval([{id:quote.id,parent_id:quote.parent_id,status:quote.status}],quote.id);
  return <div className="mt-4">
    <p><strong>{folio('PRE',quote.folio_number)} · Versión {quote.revision} · {quote.status}</strong>
      {' · '}Costo interno {quote.snapshot.costComplete===false?clarityLabels.missingCost:money(quote.snapshot.cost)}
      {' · '}Precio al cliente {money(total)}</p>
    <p className="field-hint">{seed?'Se guardará una nueva versión de este mismo trabajo y la actual no cambia.':'Se edita sobre una nueva versión: la anterior se conserva.'}</p>
    {reApproval&&<p className="inline-note mt-3" role="status"><strong>Requiere una nueva aprobación del cliente.</strong> {RE_APPROVAL_NOTICE}</p>}
  </div>;
}

// The responsible person is a plain typed name. The account behind it keeps the
// permissions and the timers, but it never stands in front of the operator.
function JobResponsible({orderId}:{orderId:string}){
  const {data,can,refresh,toast}=useBusiness();
  const task=(data.tasks??[]).find(row=>row.orderId===orderId);
  const manager=can('orders.write');
  const nameAvailable=data.taskResponsibleNameAvailable!==false;
  const [name,setName]=useState(task?.responsibleName??'');
  const [staff,setStaff]=useState<WorkshopAssignee[]>([]);
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  const attempt=useRef<{body:string;key:string}|null>(null);
  useEffect(()=>{setName(task?.responsibleName??'');},[task?.responsibleName]);
  useEffect(()=>{let active=true;
    if(manager)void workshopAssignees().then(rows=>{if(active)setStaff(rows);}).catch(()=>{});
    return()=>{active=false;};},[manager]);
  if(!manager)return <p className="field-hint">{task?.responsibleName?`Responsable: ${task.responsibleName}`:'Sin nombre de responsable registrado.'}</p>;
  async function save(){
    if(busy)return;
    let value:string|null;
    try{value=normalizeResponsibleName(name);}
    catch(cause){setError((cause as Error).message);return;}
    if(!nameAvailable&&value){setError(responsibleNameMigrationMessage);return;}
    // The account of the task is preserved; a name never reassigns it silently.
    const payload=task?{taskId:task.id,expectedVersion:task.version,assignedTo:task.assignedTo,
      reason:'Responsable del trabajo',...(value?{responsibleName:value}:{})}
      :{orderId,description:'Responsable del trabajo',assignedTo:staff[0]?.id??'',
        ...(value?{responsibleName:value}:{})};
    if(!task&&!payload.assignedTo){setError('No hay una cuenta autorizada para registrar el responsable.');return;}
    const command=task?'assign':'create';
    const body=JSON.stringify({command,payload});
    if(attempt.current?.body!==body)attempt.current={body,key:crypto.randomUUID()};
    setBusy(true);setError('');
    try{
      await executeTaskCommand(command,payload,attempt.current.key);
      attempt.current=null;
      await refresh().catch(()=>setError('El nombre se guardó, pero falta actualizar la vista.'));
      toast('Responsable del trabajo guardado.');
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  return <form className="operation-form mt-3" onSubmit={event=>{event.preventDefault();void save();}}>
    <label className="form-field"><span>Responsable del trabajo</span>
      <input aria-label="Responsable del trabajo" maxLength={responsibleNameMaxLength} disabled={busy||!nameAvailable}
        value={name} onChange={event=>setName(event.target.value)}
        placeholder="Escriba el nombre de quien hace el trabajo"/></label>
    {!nameAvailable&&<p className="inline-note" role="status">{responsibleNameMigrationMessage}</p>}
    {error&&<p role="alert" className="form-error">{error}</p>}
    <Button type="submit" variant="outline" disabled={busy}>{busy?'Guardando…':'Guardar responsable'}</Button>
  </form>;
}
