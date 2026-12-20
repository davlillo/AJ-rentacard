'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowRight,Plus} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {Button} from '@/components/ui/button';
import {PageHeading} from '@/components/molecules/page-heading';
import {reservationCommand} from '@/lib/supabase/reservations';
import {loadRentalCase,rentalHref} from '@/lib/supabase/cases';
import {creationPayload,createRentalAttempt,saveRentalDraft,confirmRentalDraft,
  type RentalCreationInput,type RentalCreationAttempt,type CreationJournal} from '@/controladores/rental-create';
import {rentalAgreementTotals} from '@/controladores/rental-lifecycle';
import {rentalDocument} from '@/lib/documents/rental-document';
import {RentalDocumentExport} from '@/components/organisms/rental-document-export';
import {Disclosure} from '@/components/organisms/disclosure';
import {CustomerRegistrationDialog,FleetVehicleRegistrationDialog} from '@/components/organisms/operational-dialog';
import {money} from '@/controladores/finanzas';
import {folio} from '@/controladores/folios';
import {shortDay} from '@/controladores/document-concept';
import styles from './rental-create-screen.module.css';

const journalKey='aj-rental-create-recovery-v1';
const emptyInput:RentalCreationInput={customerId:'',vehicleId:'',startsAt:'',endsAt:'',
  openEnded:false,dailyRate:'',cleaningMinutes:'60'};
const stageTitles=['','Revisar acuerdo','Confirmar reserva'];

// «2026-12-19T09:00» as a person reads it: 19 dic 2026 · 09:00.
const readable=(value:string)=>`${shortDay(value.slice(0,10))} · ${value.slice(11,16)}`;

export function RentalCreateScreen(){
  const {data,can,source}=useBusiness();const router=useRouter();
  const [input,setInput]=useState(emptyInput);
  const [stage,setStage]=useState(0);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  const [ready,setReady]=useState(false);const [recovery,setRecovery]=useState<CreationJournal|null>(null);
  const [saved,setSaved]=useState<RentalCreationAttempt['saved']>();
  const [opening,setOpening]=useState(false);
  // New customers and vehicles are registered in place: the agreement typed so far stays intact
  // and the new record is selected once the shared workspace includes it.
  const [registering,setRegistering]=useState<'cliente'|'vehiculo'|null>(null);
  const [pendingVehicle,setPendingVehicle]=useState('');const [optionsOpen,setOptionsOpen]=useState(false);
  const attempt=useRef<RentalCreationAttempt|null>(null);const sending=useRef(false);
  const navigating=useRef(false);const navigationTimer=useRef<number|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);const errorRef=useRef<HTMLParagraphElement>(null);
  const dirty=Object.entries(input).some(([key,value])=>value!==emptyInput[key as keyof RentalCreationInput]);
  useEffect(()=>{
    try{
      const raw=sessionStorage.getItem(journalKey);
      if(raw){
        const parsed=JSON.parse(raw) as CreationJournal;
        // A malformed lock also blocks creation rather than risking duplicate business records.
        setRecovery({key:typeof parsed.key==='string'?parsed.key:'',
          id:typeof parsed.id==='string'?parsed.id:undefined});
      }
    }catch{setError('No se pudo recuperar el intento anterior. Revise los alquileres antes de continuar.');setRecovery({key:''});}
    setReady(true);
  },[]);
  useEffect(()=>{
    const protect=(event:BeforeUnloadEvent)=>{if(dirty&&!saved){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',protect);return()=>window.removeEventListener('beforeunload',protect);
  },[dirty,saved]);
  useEffect(()=>{if(stage>0||saved)heading.current?.focus();},[stage,saved]);
  useEffect(()=>{
    if(!pendingVehicle)return;
    const created=data.vehicles.find(vehicle=>vehicle.id===pendingVehicle);
    if(!created)return;
    setPendingVehicle('');
    setInput(current=>({...current,vehicleId:created.id,dailyRate:rateOf(created)}));
  },[data.vehicles,pendingVehicle]);
  // A failed command must be visible where the operator is looking, not at the bottom of the page.
  useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
  // The folio route is compiled and fetched while the operator reads the agreement, so the
  // confirmation lands on the persisted folio without a cold navigation.
  useEffect(()=>{if(saved?.id)router.prefetch(rentalHref(saved.id));},[saved?.id,router]);
  useEffect(()=>()=>{if(navigationTimer.current)window.clearTimeout(navigationTimer.current);},[]);
  // A restored page (back/forward) is not a navigation in progress: let the operator open it again.
  useEffect(()=>{const restore=()=>{if(navigationTimer.current)window.clearTimeout(navigationTimer.current);
    navigating.current=false;setOpening(false);};window.addEventListener('pageshow',restore);
    return()=>window.removeEventListener('pageshow',restore);},[]);
  // Once a folio navigation starts, the blocking recovery lock is no longer needed: the record
  // exists and is reachable from the rental list even if this tab is closed.
  useEffect(()=>()=>{if(navigating.current)sessionStorage.removeItem(journalKey);},[]);
  function change<K extends keyof RentalCreationInput>(key:K,value:RentalCreationInput[K]){
    setInput(current=>({...current,[key]:value}));setError('');
  }
  function review(){
    try{
      creationPayload(input);
      if(!data.customers.some(customer=>customer.id===input.customerId)||
        !data.vehicles.some(vehicle=>vehicle.id===input.vehicleId&&vehicle.inRentalFleet)){
        throw new Error('Seleccione un cliente activo y un vehículo incluido en la flota.');
      }
      setError('');setStage(1);
    }catch(cause){
      const message=(cause as Error).message;
      // A rejected optional setting must be visible, never a closed panel blocking the review.
      if(/limpieza/i.test(message))setOptionsOpen(true);
      setError(message);
    }
  }
  function openFolio(href:string){
    if(navigating.current)return;
    navigating.current=true;setOpening(true);setError('');
    const expected=new URL(href,window.location.origin);
    const sameRoute=()=>window.location.pathname.replace(/\/$/,'')===expected.pathname.replace(/\/$/,'')&&
      window.location.search===expected.search;
    try{router.push(href);}
    catch{window.location.assign(href);return;}
    // The client router can be busy or its transition can fail without an error. The folio is a
    // read-only page, so a full navigation is a safe last resort that still opens the same record.
    navigationTimer.current=window.setTimeout(()=>{if(!sameRoute())window.location.assign(href);},3000);
  }
  async function recoverConfirmed(id:string){
    try{
      const file=await loadRentalCase(id);
      const row=file.reservations.find(reservation=>reservation.id===id);
      if(row?.status!=='Confirmada'||!attempt.current?.saved)return false;
      const confirmed={...attempt.current.saved,status:row.status,version:row.version};
      attempt.current.saved=confirmed;setSaved(confirmed);setError('');
      openFolio(rentalHref(confirmed.id));return true;
    }catch{return false;}
  }
  async function submit(confirm=false){
    if(sending.current||!ready||recovery)return;
    if(!can('orders.write')||source!=='supabase'){setError('No tiene permiso para guardar alquileres operativos.');return;}
    sending.current=true;setBusy(true);setError('');
    try{
      if(!attempt.current)attempt.current=createRentalAttempt(creationPayload(input),()=>crypto.randomUUID());
      if(confirm){
        const confirmed=await confirmRentalDraft(attempt.current,reservationCommand);
        if(confirmed.status!=='Confirmada')throw new Error('No se confirmó la reserva. Abra el alquiler para revisar su estado.');
        setSaved(confirmed);
        openFolio(rentalHref(confirmed.id));
      }else{
        const record=await saveRentalDraft(attempt.current,reservationCommand,value=>sessionStorage.setItem(journalKey,JSON.stringify(value)));
        setSaved(record);setStage(2);
      }
    }catch(cause){
      // A saved identity survives even if the recovery-journal update failed.
      if(attempt.current?.saved){setSaved(attempt.current.saved);setStage(2);}
      const message=(cause as Error).message;
      // The command may have committed while its answer was lost: if the version changed and the
      // server already says Confirmada, open the real folio instead of asking for a retry.
      if(confirm&&attempt.current?.saved?.status==='Borrador'&&/reserva cambió/i.test(message)){
        if(await recoverConfirmed(attempt.current.saved.id))return;
      }
      setError(message);
    }finally{sending.current=false;setBusy(false);}
  }
  const customer=data.customers.find(customer=>customer.id===input.customerId);
  const vehicle=data.vehicles.find(vehicle=>vehicle.id===input.vehicleId);
  // The agreed total follows the same formula as the server: rate times the rounded up days of 24 hours.
  let agreement:{days:number|null;total:number|null}={days:null,total:null};
  try{const payload=creationPayload(input);
    agreement=rentalAgreementTotals(String(payload.startsAt),payload.endsAt===null?null:String(payload.endsAt),Number(input.dailyRate));}
  catch{agreement={days:null,total:null};}
  // The client detail exists at agreement time: it is the same client-safe projection of the folio.
  const clientDocument=rentalDocument({
    folioNumber:saved?.folio_number,
    customerName:customer?.name??'',
    vehicleLabel:vehicle?`${vehicle.brand} ${vehicle.model}`:'',
    plate:vehicle?.plate,
    startsOn:input.startsAt.slice(0,10),
    endsOn:input.openEnded?null:input.endsAt.slice(0,10),
    days:agreement.days,
    agreedAmount:agreement.total,
    issuedAmount:null,appliedAmount:null,pendingAmount:null,
    openEnded:input.openEnded,
    statusLabel:saved?.status,
    createdAt:new Date().toISOString(),
  });
  const writable=can('orders.write')&&source==='supabase';
  if(!can('orders.read'))return <section role="alert"><h1>Acceso restringido</h1><p>No tiene permiso para consultar alquileres.</p></section>;
  return <div className={styles.screen}>
    <PageHeading title="Nuevo alquiler"/>
    {!ready?<p role="status">Recuperando formulario…</p>:recovery?<section className={styles.paper}>
      <h2 ref={heading} tabIndex={-1}>Hay un intento anterior sin revisar</h2>
      <p>Para evitar duplicados no se enviará otra creación. Revise el alquiler guardado antes de iniciar otro.</p>
      <div className={styles.actions}>
        <Button asChild><Link href={recovery.id?rentalHref(recovery.id):'/alquileres/'}>{recovery.id?'Abrir alquiler guardado':'Revisar alquileres'}</Link></Button>
        {recovery.id&&<Button variant="outline" onClick={()=>{sessionStorage.removeItem(journalKey);setRecovery(null);}}>Iniciar otro alquiler</Button>}
      </div>
    </section>:<section className={styles.paper} aria-busy={busy} aria-label="Acuerdo del alquiler">
      {(stage>0||saved)&&<div className={styles.paperHeading}>
        <h2 ref={heading} tabIndex={-1}>{saved?folio('ALQ',saved.folio_number):stageTitles[stage]}</h2>
        {saved&&<strong className={styles.stamp} data-state={saved.status}>{saved.status==='Confirmada'?'Reserva confirmada':'Borrador guardado'}</strong>}
      </div>}
      {error&&<p ref={errorRef} tabIndex={-1} className={styles.error} role="alert">{error}</p>}
      {stage===0?<form className={styles.form} onSubmit={event=>{event.preventDefault();review();}}>
        <fieldset disabled={busy||!writable}>
          <div className={styles.pick}>
            <label className="form-field"><span>Cliente</span><select aria-label="Cliente del alquiler" required value={input.customerId} onChange={event=>change('customerId',event.target.value)}>
              <option value="">Seleccionar cliente</option>{data.customers.map(customer=><option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>
            <Button type="button" variant="outline" disabled={!can('customers.write')} onClick={()=>setRegistering('cliente')}>
              <Plus size={16} aria-hidden/>Nuevo cliente</Button>
          </div>
          <div className={styles.pick}>
            <label className="form-field"><span>Vehículo</span><select aria-label="Vehículo del alquiler" required value={input.vehicleId} onChange={event=>{
              const selected=data.vehicles.find(vehicle=>vehicle.id===event.target.value);
              setInput(current=>({...current,vehicleId:event.target.value,dailyRate:selected?rateOf(selected):''}));setError('');
            }}><option value="">Seleccionar vehículo</option>{data.vehicles.filter(vehicle=>vehicle.inRentalFleet).map(vehicle=>
              <option key={vehicle.id} value={vehicle.id}>{vehicle.plate||'Sin placa'} · {vehicle.brand} {vehicle.model}</option>)}</select></label>
            <Button type="button" variant="outline" disabled={!can('vehicles.write')} onClick={()=>setRegistering('vehiculo')}>
              <Plus size={16} aria-hidden/>Nuevo vehículo</Button>
          </div>
          <div className={styles.fields}>
            <label className="form-field"><span>Entrega</span><input type="datetime-local" required value={input.startsAt} onChange={event=>change('startsAt',event.target.value)}/></label>
            <label className="form-field"><span>Devolución</span>{input.openEnded?
              <input type="text" readOnly value="Abierta, sin fecha" aria-describedby="rental-open-ended"/>:
              <input type="datetime-local" required value={input.endsAt} onChange={event=>change('endsAt',event.target.value)}/>}</label>
          </div>
          <label className={styles.check}><input type="checkbox" checked={input.openEnded} onChange={event=>change('openEnded',event.target.checked)}/>
            <span>Sin fecha de devolución <small id="rental-open-ended">El total se calcula al devolver el vehículo.</small></span></label>
          <div className={styles.fields}>
            <label className="form-field"><span>Tarifa diaria (USD)</span><input type="number" required min="0" step="0.01" inputMode="decimal" value={input.dailyRate} onChange={event=>change('dailyRate',event.target.value)}/></label>
            <p className={styles.estimate} aria-live="polite">{agreement.total!==null&&agreement.days!==null?
              <><span>{agreement.days} {agreement.days===1?'día':'días'}</span><strong>{money(agreement.total)}</strong></>:
              input.openEnded&&input.dailyRate?<span>Total al devolver</span>:<span>Complete fechas y tarifa para ver el total</span>}</p>
          </div>
          <Disclosure className={styles.options} label="Más opciones" hint={`Limpieza posterior: ${input.cleaningMinutes||'0'} min`}
            open={optionsOpen} onOpenChange={setOptionsOpen}>
            <label className="form-field"><span>Limpieza posterior (minutos)</span><input type="number" min="0" max="10080" step="1" inputMode="numeric"
              value={input.cleaningMinutes} onChange={event=>change('cleaningMinutes',event.target.value)}/></label>
          </Disclosure>
        </fieldset>
        <div className={styles.actions}><Button type="submit" disabled={!writable}>Revisar acuerdo <ArrowRight size={16} aria-hidden/></Button></div>
      </form>:<div className={styles.review}>
        <dl><div><dt>Cliente</dt><dd>{customer?.name}</dd></div><div><dt>Vehículo</dt><dd>{vehicle?.plate} · {vehicle?.brand} {vehicle?.model}</dd></div>
          <div><dt>Entrega</dt><dd>{readable(input.startsAt)}</dd></div>
          <div><dt>Devolución</dt><dd>{input.openEnded?'Abierta, sin fecha':readable(input.endsAt)}</dd></div>
          <div><dt>Tarifa diaria</dt><dd>{money(Number(input.dailyRate))}</dd></div>
          <div><dt>Total acordado</dt><dd>{agreement.total===null?'Se calcula al devolver':`${money(agreement.total)} · ${agreement.days} ${agreement.days===1?'día':'días'}`}</dd></div></dl>
        <p className={styles.note}>{saved?'Las fechas se bloquean al confirmar la reserva.':'Guardar no bloquea las fechas: la disponibilidad se verifica al confirmar.'}</p>
        <div className={styles.actions}>{saved?(saved.status==='Confirmada'?<>
          <Button disabled={opening} onClick={()=>openFolio(rentalHref(saved.id))}>{opening?'Abriendo alquiler…':'Abrir alquiler'}</Button>
        </>:<>
          <Button disabled={busy||!can('orders.write')} onClick={()=>void submit(true)}>{busy?'Confirmando…':'Confirmar reserva y abrir alquiler'}</Button>
          <Button variant="outline" asChild><Link href={rentalHref(saved.id)}>Continuar en el alquiler sin confirmar</Link></Button>
        </>):<>
          <Button disabled={busy||!can('orders.write')} onClick={()=>void submit()}>{busy?'Guardando…':attempt.current?'Reintentar el mismo borrador':'Guardar borrador'}</Button>
          <Button variant="outline" disabled={busy||!!attempt.current} onClick={()=>setStage(0)}>Corregir datos</Button>
        </>}</div>
        {opening&&<p className={styles.note} role="status">Reserva confirmada. Abriendo el alquiler…</p>}
        {attempt.current&&!saved&&<p className={styles.note}>Si la respuesta se perdió, reintente: se usan los mismos datos y no se duplica.</p>}
        {saved&&<Disclosure className={styles.options} label="Detalle para el cliente"
          hint="Opcional · documento para el cliente antes de entregar el vehículo">
          <RentalDocumentExport document={clientDocument}/>
        </Disclosure>}
      </div>}
    </section>}
    {!can('orders.write')&&<p role="status">No tiene permiso para crear alquileres.</p>}
    <Link className={styles.back} href="/alquileres/" onClick={event=>{
      if(dirty&&!saved&&!window.confirm('Hay datos sin guardar. ¿Desea volver a los alquileres?'))event.preventDefault();
    }}>← Volver a los alquileres</Link>
    {registering==='cliente'&&<CustomerRegistrationDialog onClose={()=>setRegistering(null)}
      onSaved={id=>{setRegistering(null);change('customerId',id);}}/>}
    {registering==='vehiculo'&&<FleetVehicleRegistrationDialog onClose={()=>setRegistering(null)}
      onSaved={id=>{setRegistering(null);setPendingVehicle(id);}}/>}
  </div>;
}

// An unconfirmed rate is not an agreement: the operator types it instead of inheriting a zero.
function rateOf(vehicle:{daily:number;unverified_fields?:string[]}):string{
  return vehicle.unverified_fields?.includes('daily')?'':String(vehicle.daily);
}
