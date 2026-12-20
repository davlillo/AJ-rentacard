'use client';
import {useRef,useState} from 'react';
import {ArrowRight,Eye,EyeOff,LoaderCircle,LockKeyhole,Mail} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {createSupabaseBrowserClient} from '@/lib/supabase/client';
import {isShowcase} from '@/lib/showcase';
import {ShowcaseAccess} from './showcase-access';
import styles from './session-form.module.css';

export function SessionForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [visible,setVisible] = useState(false);
  const sending=useRef(false);
  return <main className={styles.page}>
    <section className={styles.showcase} aria-label="AJ Rent a Car">
      <div className={styles.brand}>
        <img src="/aj-icon.svg" width="52" height="52" alt="AJ"/>
        <strong>Rent a Car</strong>
      </div>
      <div className={styles.editorial}>
        <h2>Su negocio,<br/>a toda marcha.</h2>
        <p className={styles.caption}>Alquileres, taller, cobros y gastos en un solo lugar.</p>
      </div>
      <div className={styles.stage} aria-hidden="true">
        <img src="/images/aj-red-suv.png" width="1536" height="1024" alt="" fetchPriority="high"/>
      </div>
    </section>
    <section className={styles.access} aria-labelledby="aj-login-title">
      <div className={styles.formArea}>
        <h1 id="aj-login-title">Ingresar al sistema</h1>
        <p className={styles.description} id="aj-login-description">{isShowcase?'Acceda a su espacio de trabajo.':'Use su cuenta de trabajo.'}</p>
        {isShowcase&&<ShowcaseAccess/>}
        {!isShowcase&&<form className={styles.form} aria-describedby="aj-login-description" aria-busy={busy} onSubmit={async event => {
        event.preventDefault();
        if(sending.current)return;
        sending.current=true;
        const fields = new FormData(event.currentTarget);
        setBusy(true); setError('');
        try {
          const {error} = await createSupabaseBrowserClient().auth.signInWithPassword({
            email: String(fields.get('email')), password: String(fields.get('password')),
          });
          if (error) setError('No se pudo iniciar sesión. Revise sus credenciales y la conexión.');
        } catch {setError('No hay conexión con el sistema. Revise su internet e intente de nuevo.');}
        finally {sending.current=false;setBusy(false);}
      }}>
          <fieldset disabled={busy}>
            <label htmlFor="aj-login-email">Correo electrónico</label>
            <div className={styles.inputWrap}><Mail size={18} aria-hidden="true"/>
              <input id="aj-login-email" name="email" type="email" autoComplete="username" required
                placeholder="nombre@empresa.com" spellCheck={false} autoCapitalize="none"
                aria-invalid={!!error} aria-describedby={error?'aj-login-error':undefined}/>
            </div>
            <label htmlFor="aj-login-password">Contraseña</label>
            <div className={styles.inputWrap}><LockKeyhole size={18} aria-hidden="true"/>
              <input id="aj-login-password" name="password" type={visible?'text':'password'} autoComplete="current-password" required
                placeholder="Ingrese su contraseña" aria-invalid={!!error} aria-describedby={error?'aj-login-error':undefined}/>
              <button className={styles.visibility} type="button" onClick={()=>setVisible(previous=>!previous)}
                aria-label={visible?'Ocultar contraseña':'Mostrar contraseña'} aria-pressed={visible}>
                {visible?<EyeOff size={19}/>:<Eye size={19}/>}</button>
            </div>
            {error && <p id="aj-login-error" className={styles.error} role="alert">{error}</p>}
            <Button className={styles.submit} type="submit" disabled={busy}>
              {busy?<><LoaderCircle size={18} className={styles.spinner} aria-hidden="true"/>Ingresando…</>:<>Ingresar<ArrowRight size={18} aria-hidden="true"/></>}
            </Button>
          </fieldset>
        </form>}
        {!isShowcase&&<p className={styles.help}>¿Necesita una cuenta o recuperar su acceso?<br/><strong>Comuníquese con la administración de AJ.</strong></p>}
      </div>
    </section>
  </main>;
}
