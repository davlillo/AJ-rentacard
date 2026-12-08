'use client';
import {useState} from 'react';
import Link from 'next/link';
import {Plus,Search} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {TallerScreen} from './taller-screen';
import {PageHeading} from '@/components/molecules/page-heading';
import {Button} from '@/components/ui/button';
import {Badge,statusTone} from '@/components/atoms/badge';
import {TaskBoard} from '@/components/organisms/task-board';
import {orderHref,vehicleHref} from '@/lib/supabase/cases';
import {folio} from '@/controladores/folios';
import {AdaptiveTable} from '@/components/organisms/adaptive-table';
import {Pagination,usePagination} from '@/components/organisms/pagination';
import {workshopClientVehicles} from '@/controladores/workshop-client-vehicles';
import styles from './operational-workshop.module.css';
import {Disclosure} from '@/components/organisms/disclosure';
import {workshopListCounts,workshopListFilters,workshopListOrders,type WorkshopListFilter} from '@/controladores/workshop-list';

export function WorkshopScreen(){const {source}=useBusiness();return source==='supabase'?<WorkshopWorkspace/>:<TallerScreen/>;}
function WorkshopWorkspace(){
  const {data,open,can}=useBusiness();const [tab,setTab]=useState('Todos los trabajos');const [query,setQuery]=useState('');
  // History is never hidden: every status has its tab and its count, newest first.
  const [status,setStatus]=useState<WorkshopListFilter>('active');const [taskJob,setTaskJob]=useState('');
  const scoped=data.orders.filter(o=>(tab==='Todos los trabajos'||tab==='Tareas'||o.area===tab)&&
    `${o.id} ${o.service} ${data.vehicles.find(v=>v.id===o.vehicleId)?.plate} ${data.customers.find(c=>c.id===o.customerId)?.name??''}`.toLowerCase().includes(query.toLowerCase()));
  const counts=workshopListCounts(scoped);
  const jobs=workshopListOrders(scoped,status);
  const page=usePagination(jobs,tab+status+query);
  const clientVehicles=workshopClientVehicles(data.vehicles,data.orders);
  return <><PageHeading title="Taller" description="Folios de mecánica y pintura, del ingreso a la entrega."
      actions={can('orders.write')
        ?<Button asChild><Link href="/taller/nuevo/"><Plus size={16}/>Nueva entrada</Link></Button>
        :<Button disabled><Plus size={16}/>Nueva entrada</Button>}/>
    <div className="module-toolbar"><nav className="module-tabs" aria-label="Áreas del taller">{['Todos los trabajos','Mecánica','Pintura','Tareas'].map(t=>
      <button key={t} className={tab===t?'active':''} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav></div>
    {tab==='Tareas'?<section className="panel p-5"><label className="form-field mb-5"><span>Trabajo de taller</span><select aria-label="Trabajo para las tareas" value={taskJob} onChange={e=>setTaskJob(e.target.value)}>
      <option value="">Todas las tareas</option>{data.orders.filter(o=>o.status!=='Entregado').map(o=><option value={o.id} key={o.id}>{data.vehicles.find(v=>v.id===o.vehicleId)?.plate} · {o.service}</option>)}</select></label>
      <TaskBoard key={taskJob} orderId={taskJob||undefined}/></section>:
      <section className={`panel ${styles.records}`} aria-label="Folios de taller">
        <div className={styles.recordsHeading}>
          <div role="group" aria-label="Estado de los trabajos" className={styles.statusTabs}>
            {workshopListFilters.map(filter=><button key={filter.key} type="button" aria-pressed={status===filter.key}
              className={status===filter.key?styles.statusActive:undefined} onClick={()=>setStatus(filter.key)}>
              {filter.label}<span className={styles.count}>{counts[filter.key]}</span></button>)}
          </div>
          <label className={styles.search}><Search size={15} aria-hidden="true"/>
            <input aria-label="Buscar trabajo de taller" placeholder="Placa, cliente o trabajo" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        </div>
        <div className="table-scroll"><AdaptiveTable><thead><tr><th>Folio</th><th>Vehículo</th><th>Área</th><th>Ingreso</th><th>Estado</th><th/></tr></thead>
        <tbody>{page.items.map(o=>{const car=data.vehicles.find(v=>v.id===o.vehicleId);return <tr key={o.id}>
          <td><div className={styles.folioIdentity}><span className={styles.folioMark} data-internal={!!o.internalJob} aria-hidden="true">OT</span>
            <div><Link className={styles.folioNumber} href={orderHref(o.id)}>{folio('OT',o.id)}</Link><strong>{o.service}</strong>
              <small>{o.internalJob?'Mantenimiento interno':data.customers.find(c=>c.id===o.customerId)?.name||'Cliente por confirmar'}</small></div></div></td>
          <td><Link href={vehicleHref(o.vehicleId)}><strong>{car?.plate||'Sin placa'}</strong></Link><small>{car?.brand} {car?.model}</small></td>
          <td>{o.area}</td><td>{o.status==='Presupuesto'?<small>Sin recepción</small>:o.occurredAt?new Date(o.occurredAt).toLocaleDateString('es-SV',{timeZone:'America/El_Salvador'}):'—'}</td>
          <td><Badge tone={statusTone(o.status)}>{o.status}</Badge>{!!o.pendingFields?.length&&<small>Recepción por completar</small>}</td>
          <td><Button variant="outline" size="sm" asChild><Link href={orderHref(o.id)}>Abrir folio</Link></Button></td></tr>;})}</tbody></AdaptiveTable></div>
        {!jobs.length&&<p className="module-empty">{query?'Ningún folio coincide con la búsqueda.':status==='active'&&counts.all>0?'No hay trabajos activos. Revise «Entregados» o «Todos» para el historial.':'No hay folios en esta vista.'}</p>}
        <Pagination {...page}/></section>}
    <Disclosure className="mt-5" label="Vehículos de clientes del taller" hint={`${clientVehicles.length} con trabajos abiertos`}><section className="panel mt-4"><div className="table-scroll"><AdaptiveTable><thead><tr><th>Placa</th><th>Vehículo</th><th/></tr></thead><tbody>
      {clientVehicles.map(v=><tr key={v.id}><td>{v.plate||'Sin registrar'}</td><td>{v.brand} {v.model}</td><td><Link className="text-link" href={vehicleHref(v.id)}>Ver expediente →</Link></td></tr>)}</tbody></AdaptiveTable></div>
      {!clientVehicles.length&&<p className="module-empty">No hay vehículos de clientes con trabajos abiertos.</p>}
      <div className="p-4"><Button variant="outline" disabled={!can('vehicles.write')} onClick={()=>open('vehiculo','client')}>Registrar vehículo de cliente</Button></div></section></Disclosure>
  </>;
}
