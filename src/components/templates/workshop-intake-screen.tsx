'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useBusiness} from '@/hooks/use-business';
import {WorkshopIntakeScreen as IntakeFlowScreen} from '@/components/organisms/workshop-intake';
import styles from './workshop-intake-screen.module.css';

// «Nueva entrada» has its own route so the operator starts on a clean screen, the way a new
// rental does. The flow, its checks and its command are the ones already used by the dialog.
export function WorkshopIntakeCreateScreen(){
  const router=useRouter();const {can,source}=useBusiness();
  if(!can('orders.read'))return <section role="alert"><h1>Acceso restringido</h1>
    <p>No tiene permiso para consultar los trabajos del taller.</p></section>;
  // The demonstration workspace cannot create folios: it says so instead of offering a form
  // whose only possible outcome is an error.
  if(source!=='supabase')return <div className={styles.screen}><section role="status">
    <h1>Nueva entrada de taller</h1>
    <p className={styles.note}>Las entradas se registran en el modo operativo. Esta vista es una demostración.</p>
    <Link className={styles.back} href="/taller/">← Volver a los trabajos</Link>
  </section></div>;
  return <div className={styles.screen}>
    <IntakeFlowScreen onLeave={()=>router.push('/taller/')}/>
    {!can('orders.write')&&<p role="status" className={styles.note}>No tiene permiso para registrar entradas de taller.</p>}
    <Link className={styles.back} href="/taller/">← Volver a los trabajos</Link>
  </div>;
}
