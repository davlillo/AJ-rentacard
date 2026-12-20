'use client';
import {useRef,useState} from 'react';
import Link from 'next/link';
import {Check,CarFront,UserRound,ClipboardCheck} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {CustomerRegistrationDialog} from './operational-dialog';
import {eligibleIntakeVehicles,intakeProposal,intakeProgress,IntakeAttempt,type IntakeDraft} from '@/controladores/workshop-intake';
import {orderHref} from '@/lib/supabase/cases';
import {folio} from '@/controladores/folios';
import type {Vehicle} from '@/types';
import styles from './workshop-intake.module.css';

const emptyVehicle={plate:'',brand:'',model:'',year:'',color:'',category:'Sedán'};
const NEW_VEHICLE='new';

// The same intake flow serves two surfaces. Opened from a vehicle file it stays a dialog over
// that file; «Nueva entrada» in Taller opens it as its own clean screen. One form, one command,
// one set of checks: only the frame around it changes.
export function WorkshopIntake(){
  const {modal,close}=useBusiness();
  return <IntakeFlow vehicleId={modal.id} onClose={close} chrome="dialog"/>;
}

export function WorkshopIntakeScreen({vehicleId,onLeave}:{vehicleId?:string;onLeave:()=>void}){
  return <IntakeFlow vehicleId={vehicleId} onClose={onLeave} chrome="page"/>;
}

function IntakeFlow({vehicleId,onClose,chrome}:{vehicleId?:string;onClose:()=>void;chrome:'dialog'|'page'}){
  const {data,can,command,refresh}=useBusiness();
  const close=onClose;
  const initial=data.vehicles.find(car=>car.id===vehicleId);
  const [draft,setDraft]=useState<IntakeDraft>({
    internalJob:!!initial?.inRentalFleet,customerId:'',vehicleId:initial?.id??'',
    service:'',area:'Mecánica',due:'',newVehicle:null,
  });
  const [step,setStep]=useState(0);
  const [registering,setRegistering]=useState(false);
  const [createdCustomer,setCreatedCustomer]=useState<{id:string;name:string}|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [orderId,setOrderId]=useState('');
  const [locked,setLocked]=useState(false);
  const attempt=useRef(new IntakeAttempt());
  const proposal=useRef<ReturnType<typeof intakeProposal>|null>(null);
  const selectedVersion=useRef(initial?.version);
  const set=(patch:Partial<IntakeDraft>)=>setDraft(current=>({...current,...patch}));
  const eligible=eligibleIntakeVehicles(data.vehicles,data.orders,draft.internalJob);
  const customer=data.customers.find(row=>row.id===draft.customerId)??(createdCustomer?.id===draft.customerId?createdCustomer:null);
  const vehicle=eligible.find(row=>row.id===draft.vehicleId);
  const vehicleReady=!!(draft.newVehicle?draft.newVehicle.brand.trim()&&draft.newVehicle.model.trim()&&
    Number(draft.newVehicle.year)>=1900&&Number(draft.newVehicle.year)<=2100:vehicle);
  const belongs=(car:Vehicle):boolean=>!draft.internalJob&&!!customer&&car.ownerCustomerId===customer.id;
  const own=eligible.filter(belongs),others=eligible.filter(car=>!belongs(car));
  const vehicleLabel=draft.internalJob?'Vehículo de flota disponible':'Vehículo del cliente';
  const vehicleOption=(car:Vehicle)=><option value={car.id} key={car.id}>{car.plate||'Sin placa'} · {car.brand} {car.model}</option>;
  const chooseVehicle=(id:string):void=>{
    const isNew=id===NEW_VEHICLE;set({newVehicle:isNew?{...emptyVehicle}:null,vehicleId:isNew?'':id});
    selectedVersion.current=data.vehicles.find(car=>car.id===id)?.version;
  };
  const identityReady=draft.internalJob||!!customer;
  const progress=intakeProgress(identityReady,vehicleReady,!!orderId);
  const steps=draft.internalJob?['Tipo de trabajo','Vehículo','Trabajo']:['Cliente','Vehículo','Trabajo'];
  const switchType=(internalJob:boolean)=>{
    set({internalJob,vehicleId:'',newVehicle:null});selectedVersion.current=undefined;setStep(0);
  };
  async function submit(){
    if(busy||orderId)return;
    setError('');
    try{
      if(!identityReady)throw new Error('Seleccione un cliente activo.');
      if(!proposal.current){
        const cars=data.vehicles.map(car=>car.id===draft.vehicleId?{...car,version:selectedVersion.current}:car);
        proposal.current=intakeProposal(draft,cars,data.orders,can);
      }
      // Recheck current permissions even when replaying a request after a lost response.
      if(!can('orders.write')||(proposal.current.payload.newVehicle&&!can('vehicles.write'))){
        throw new Error('No tiene permiso para registrar esta entrada.');
      }
      setBusy(true);setLocked(true);
      const result=await attempt.current.submit(proposal.current,command);
      if(result)setOrderId(result.id);
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  const dialog=chrome==='dialog';
  const Title=dialog?DialogTitle:'h1';
  const Intro=dialog?DialogDescription:'p';
  const registration=registering&&<CustomerRegistrationDialog onClose={()=>setRegistering(false)} onSaved={id=>{
    setCreatedCustomer({id,name:'Cliente nuevo'});set({customerId:id});setRegistering(false);
  }}/>;
  const body=<>
        <header className={styles.header}>
          <Title className={styles.title}>{orderId?'Trabajo creado':'Nueva entrada al taller'}</Title>
          <Intro>{orderId?'El vehículo ya está en el taller.':'Tres pasos: quién lo trae, qué vehículo es y qué hay que hacerle.'}</Intro>
        </header>
        <ol className={styles.steps} aria-label="Progreso de la entrada">
          {steps.map((label,index)=><li key={label} data-complete={progress>index} aria-current={!orderId&&step===index?'step':undefined}>
            <span className={styles.circle} aria-hidden="true">{progress>index?<Check size={17}/>:index+1}</span>
            <span>{label}</span>
          </li>)}
        </ol>
        {orderId?<section className={styles.success} role="status"><ClipboardCheck size={32}/>
          <h2>{folio('OT',orderId)}</h2><p>Sigue: anotar cómo llegó el vehículo y hacer el presupuesto.</p>
          <Button asChild><Link href={orderHref(orderId)} onClick={dialog?close:undefined}>Abrir el trabajo</Link></Button>
        </section>:<form onSubmit={event=>{event.preventDefault();if(step<2)setStep(step+1);else void submit();}}>
          <fieldset disabled={busy||locked} className={styles.fields}>
            <section hidden={step!==0}>
              <div className={styles.types} aria-label="Tipo de entrada">
                <button type="button" aria-pressed={!draft.internalJob} onClick={()=>switchType(false)}>
                  <UserRound size={20}/><strong>Cliente del taller</strong><small>Vehículo fuera de la flota de alquiler</small>
                </button>
                <button type="button" aria-pressed={draft.internalJob} onClick={()=>switchType(true)}>
                  <CarFront size={20}/><strong>Mantenimiento interno</strong><small>Vehículo de la flota · sin venta a cliente</small>
                </button>
              </div>
              {draft.internalJob?<p className={styles.note}>No se le cobra a nadie: sus gastos cuentan como costo del negocio.</p>:<>
                <label className="form-field"><span>Cliente del trabajo</span><select aria-label="Cliente del trabajo" value={draft.customerId} onChange={e=>set({customerId:e.target.value})}>
                  <option value="">Seleccionar cliente</option>
                  {data.customers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
                  {createdCustomer&&!data.customers.some(row=>row.id===createdCustomer.id)&&<option value={createdCustomer.id}>{createdCustomer.name}</option>}
                </select></label>
                <Button type="button" variant="outline" disabled={!can('customers.write')} onClick={()=>setRegistering(true)}>Registrar nuevo cliente</Button>
              </>}
            </section>
            <section hidden={step!==1}>
              <h2 className={styles.sectionTitle}>{draft.internalJob?'¿Qué vehículo de la flota?':'¿Qué vehículo trae?'}</h2>
              <label className="form-field"><span>{vehicleLabel}</span><select aria-label={vehicleLabel} value={draft.newVehicle?NEW_VEHICLE:draft.vehicleId} onChange={e=>chooseVehicle(e.target.value)}>
                <option value="">Seleccionar vehículo</option>
                {!!own.length&&<optgroup label={`De ${customer?.name??'este cliente'}`}>{own.map(vehicleOption)}</optgroup>}
                {!draft.internalJob&&<option value={NEW_VEHICLE} disabled={!can('vehicles.write')}>+ Registrar un vehículo nuevo</option>}
                {!!others.length&&(draft.internalJob?others.map(vehicleOption):<optgroup label="Otros vehículos del taller">{others.map(vehicleOption)}</optgroup>)}
              </select></label>
              {draft.newVehicle&&!draft.internalJob?<>
                <p className={styles.note}>Quedará registrado a nombre de {customer?.name??'este cliente'}.</p>
                <div className={styles.vehicleFields}>{(['plate','brand','model','year','color'] as const).map(key=>
                  <label className="form-field" key={key}><span>{{plate:'Placa (si se conoce)',brand:'Marca',model:'Modelo',year:'Año',color:'Color (opcional)'}[key]}</span>
                    <input name={key} value={draft.newVehicle![key]} type={key==='year'?'number':'text'} min={key==='year'?1900:undefined} max={key==='year'?2100:undefined}
                      maxLength={key==='plate'?30:100} onChange={e=>set({newVehicle:{...draft.newVehicle!,[key]:e.target.value}})}/>
                  </label>)}
                  <label className="form-field"><span>Categoría</span><select value={draft.newVehicle.category} onChange={e=>set({newVehicle:{...draft.newVehicle!,category:e.target.value}})}>
                    {['Sedán','SUV','Pickup','Compacto'].map(value=><option key={value}>{value}</option>)}
                  </select></label>
                </div>
              </>:<>
                {vehicle&&<dl className={styles.identity}><div><dt>Relación de propiedad</dt><dd>{vehicle.ownership??'Por confirmar'}</dd></div>
                  <div><dt>Flota de alquiler</dt><dd>{vehicle.inRentalFleet?'Sí':'No'}</dd></div></dl>}
                <p className={styles.note}>¿No aparece? Puede tener un trabajo abierto: búsquelo en Taller.</p>
              </>}
            </section>
            <section hidden={step!==2}>
              <h2 className={styles.sectionTitle}>¿Qué hay que hacerle?</h2>
              <p className={styles.note}><strong>{draft.internalJob?'Mantenimiento interno':customer?.name}</strong><br/>
                {draft.newVehicle?`${draft.newVehicle.plate||'Sin placa'} · ${draft.newVehicle.brand} ${draft.newVehicle.model}`:`${vehicle?.plate||'Sin placa'} · ${vehicle?.brand??''} ${vehicle?.model??''}`}</p>
              <label className="form-field"><span>Trabajo solicitado</span><textarea placeholder="Ej. cambiar 4 llantas y la puerta delantera" name="service" maxLength={2000} value={draft.service} onChange={e=>set({service:e.target.value})}/></label>
              <div className={styles.vehicleFields}><label className="form-field"><span>Área</span><select value={draft.area} onChange={e=>set({area:e.target.value})}><option>Mecánica</option><option>Pintura</option></select></label>
                <label className="form-field"><span>Fecha de entrega prometida (opcional)</span><input type="date" value={draft.due} onChange={e=>set({due:e.target.value})}/></label></div>
            </section>
          </fieldset>
          {error&&<p className="form-error" role="alert">{error}</p>}
          {locked&&error&&<p className={styles.note}>Sus datos se conservan. Reintentar recupera exactamente la misma solicitud, sin crear otra entrada.</p>}
          {locked&&error.includes('registro cambió')&&<Button type="button" variant="outline" disabled={busy} onClick={async()=>{
            setBusy(true);try{await refresh();attempt.current.resetAfterVersionConflict();proposal.current=null;
              setLocked(false);setStep(1);set({vehicleId:''});setError('Seleccione nuevamente el vehículo actualizado.');
            }catch{setError('No se pudo actualizar. Sus datos se conservan.');}finally{setBusy(false);}
          }}>Actualizar vehículo y revisar</Button>}
          <footer className={styles.footer}>
            <Button type="button" variant="outline" disabled={busy} onClick={()=>step>0&&!locked?setStep(step-1):close()}>{step>0&&!locked?'Atrás':dialog?'Cerrar':'Volver'}</Button>
            <Button type="submit" disabled={busy||!can('orders.write')||
              (!locked&&(step===0?!identityReady:step===1?!vehicleReady:!draft.service.trim()||!vehicleReady||!identityReady))}>
              {busy?'Guardando…':locked?'Reintentar misma entrada':step===2?'Crear trabajo':'Continuar'}
            </Button>
          </footer>
        </form>}
  </>;
  if(!dialog)return <>
    <section className={styles.screen} data-testid="workshop-intake" aria-busy={busy}>{body}</section>
    {registration}
  </>;
  return <>
    <Dialog open onOpenChange={open=>!open&&!busy&&!registering&&close()}>
      <DialogContent className={styles.dialog} closeDisabled={busy||registering} data-testid="workshop-intake">
        {body}
      </DialogContent>
    </Dialog>
    {registration}
  </>;
}
