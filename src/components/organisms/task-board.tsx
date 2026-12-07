'use client';
import {useEffect, useRef, useState} from 'react';
import {Plus} from 'lucide-react';
import {useBusiness} from '@/hooks/use-business';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/atoms/badge';
import {executeTaskCommand, normalizeResponsibleName, responsibleNameMaxLength, responsibleNameMigrationMessage, workshopAssignees,
  type TaskCommand, type WorkshopAssignee} from '@/lib/supabase/tasks';
import {createSupabaseBrowserClient} from '@/lib/supabase/client';
import type {WorkshopTask} from '@/types';
import {TaskTimeDisclosure} from '@/components/organisms/task-time';
import {AdaptiveTable} from './adaptive-table';
import {Pagination,usePagination} from './pagination';
import {folio} from '@/controladores/folios';
import styles from './task-board.module.css';

// The server keeps an authorized account behind every task for permissions and timers.
// The operator never picks it: the current user when authorized, otherwise the first
// authorized account. An empty account is never sent.
async function defaultAccount(staff: WorkshopAssignee[]): Promise<string> {
  if (!staff.length) return '';
  const user = await createSupabaseBrowserClient().auth.getUser().then(result => result.data.user?.id ?? null).catch(() => null);
  return staff.find(person => person.id === user)?.id ?? staff[0].id;
}

export function TaskBoard({orderId}: {orderId?: string}) {
  const {data, can, refresh, toast} = useBusiness();
  const [account, setAccount] = useState('');
  const [staffLoaded, setStaffLoaded] = useState(false);
  const [description, setDescription] = useState('');
  const [responsibleName, setResponsibleName] = useState('');
  const [editing, setEditing] = useState<WorkshopTask|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const attempt = useRef<{body: string; key: string} | null>(null);
  const manager = can('orders.write');
  const nameAvailable = data.taskResponsibleNameAvailable !== false;
  const tasks = (data.tasks ?? []).filter(task => !orderId || task.orderId === orderId);
  const page=usePagination(tasks,orderId??'');
  useEffect(() => {
    let active = true;
    if (manager) void workshopAssignees().then(defaultAccount).then(id => {if (active) {setAccount(id); setStaffLoaded(true);}})
      .catch(error => {if (active) {setError(error.message); setStaffLoaded(true);}});
    return () => {active = false;};
  }, [manager]);
  useEffect(() => {if (!manager) {setAccount(''); setEditing(null); setResponsibleName('');}}, [manager]);
  useEffect(() => {if (error) errorRef.current?.focus();}, [error]);

  async function submit(command: TaskCommand, payload: Record<string,unknown>) {
    if (sending.current) return false;
    const body = JSON.stringify({command,payload});
    if (attempt.current?.body !== body) attempt.current = {body,key:crypto.randomUUID()};
    sending.current = true; setBusy(true); setError('');
    try {
      await executeTaskCommand(command,payload,attempt.current.key);
      await refresh().catch(() => setError('El cambio se guardó, pero falta actualizar la vista.'));
      if (command === 'create') {setDescription(''); setResponsibleName('');}
      if (command === 'assign') setEditing(null);
      toast('Tarea guardada.');
      return true;
    } catch (error) {setError((error as Error).message); return false;}
    finally {sending.current = false; setBusy(false);}
  }
  const noAccount = staffLoaded && !account;
  return <section className={styles.board} aria-label={orderId ? `Tareas de ${folio('OT',orderId)}` : 'Tareas asignadas'}>
    {!orderId && <h2 className={styles.title}>Tareas asignadas</h2>}
    {manager && !nameAvailable && <p className={styles.notice} role="status">{responsibleNameMigrationMessage}</p>}
    {manager && orderId && <form className={styles.create} aria-label="Agregar tarea" onSubmit={event => {
      event.preventDefault();
      if (!account) {setError('No hay una cuenta autorizada para registrar tareas.'); return;}
      if (!nameAvailable && normalizeResponsibleName(responsibleName)) {setError(responsibleNameMigrationMessage); return;}
      void submit('create',{orderId,description,assignedTo:account,
        ...(nameAvailable ? {responsibleName:normalizeResponsibleName(responsibleName)} : {})});
    }}>
      <label className="form-field"><span>Tarea</span><input aria-label="Nueva tarea" required maxLength={2000}
        placeholder="Ej. cambiar pastillas de freno" disabled={busy} value={description} onChange={event => setDescription(event.target.value)}/></label>
      <label className="form-field"><span>Responsable</span>
        <input aria-label="Responsable del trabajo" maxLength={responsibleNameMaxLength}
          placeholder="Nombre de quien la hace" disabled={busy || !nameAvailable}
          value={responsibleName} onChange={event => setResponsibleName(event.target.value)}/></label>
      <Button type="submit" variant="outline" disabled={busy || noAccount || !staffLoaded}><Plus size={15} aria-hidden="true"/>Agregar tarea</Button>
    </form>}
    {!!tasks.length && <div className="table-scroll"><AdaptiveTable><thead><tr><th>Tarea</th><th>Responsable</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
      <tbody>{page.items.map(task => <tr key={task.id}><td><strong>{task.description}</strong>{!orderId && <small>{folio('OT',task.orderId)}</small>}</td>
        <td>{editing?.id === task.id ?
          <form className={styles.inlineEdit} aria-label={`Responsable de ${task.description}`} onSubmit={event => {
            event.preventDefault(); const fields = new FormData(event.currentTarget);
            const name = String(fields.get('responsibleName'));
            if (!nameAvailable && name !== (editing.responsibleName ?? '')) {setError(responsibleNameMigrationMessage); return;}
            // The account behind the task is kept as it is: only the typed name changes.
            void submit('assign',{taskId:editing.id,expectedVersion:editing.version,assignedTo:editing.assignedTo,
              reason:'Cambio de responsable',...(nameAvailable ? {responsibleName:normalizeResponsibleName(name)} : {})});
          }}>
            <input aria-label={`Responsable del trabajo de ${task.description}`} name="responsibleName"
              defaultValue={editing.responsibleName ?? ''} maxLength={responsibleNameMaxLength}
              disabled={busy || !nameAvailable} autoFocus/>
            <Button size="sm" type="submit" disabled={busy}>Guardar</Button>
            <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancelar</Button>
          </form> :
          <span className={task.responsibleName ? undefined : styles.muted}>{task.responsibleName || 'Sin responsable'}</span>}</td>
        <td><Badge tone={task.status === 'Finalizada' ? 'green' : task.status === 'En proceso' ? 'blue' : 'gray'}>{task.status}</Badge></td>
        <td><div className={styles.rowActions}>
          {task.status !== 'Finalizada' && <Button size="sm" variant="outline" disabled={busy} onClick={() => {void submit('transition',{
            taskId:task.id,expectedVersion:task.version,status:task.status === 'Pendiente' ? 'En proceso' : 'Finalizada',
          });}}>{task.status === 'Pendiente' ? 'Iniciar' : 'Finalizar'}</Button>}
          {manager && task.status !== 'Finalizada' && editing?.id !== task.id && <Button size="sm" variant="ghost" disabled={busy}
            onClick={() => {setEditing({...task}); setError('');}}>Cambiar responsable</Button>}
          <TaskTimeDisclosure task={task}/></div></td>
      </tr>)}</tbody></AdaptiveTable></div>}
    {tasks.length > 0 && <Pagination {...page}/>}
    {!tasks.length && <p className={styles.empty}>{orderId ? 'Sin tareas. Son opcionales: agréguelas solo si ayudan a organizar el trabajo.' : 'No hay tareas visibles para este usuario.'}</p>}
    {error && <p ref={errorRef} tabIndex={-1} className="form-error" role="alert">{error}</p>}
  </section>;
}
