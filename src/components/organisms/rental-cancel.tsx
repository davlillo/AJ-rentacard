'use client';
import {useId,useState} from 'react';
import {XCircle} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogTitle,DialogTrigger} from '@/components/ui/dialog';
import styles from './rental-cancel.module.css';

// Canceling a reservation that was never delivered is a deliberate, rare decision: one
// discreet button opens a confirmation dialog that asks for the reason. Nothing is
// canceled until the operator confirms, and the debt and receipts are never erased.
export function RentalCancel({busy,error,onConfirm}:{busy:boolean;error:string;onConfirm:(reason:string)=>Promise<boolean>}){
  const [open,setOpen]=useState(false);const [reason,setReason]=useState('');
  const fieldId=useId();
  return <Dialog open={open} onOpenChange={next=>{if(!busy){setOpen(next);if(!next)setReason('');}}}>
    <DialogTrigger asChild><Button type="button" variant="ghost" className={styles.cancelTrigger}>
      <XCircle size={15} aria-hidden="true"/>Cancelar reserva</Button></DialogTrigger>
    <DialogContent closeDisabled={busy} aria-describedby={fieldId+'-description'}>
      <DialogTitle className={styles.dialogTitle}>Cancelar esta reserva</DialogTitle>
      <DialogDescription id={fieldId+'-description'} className={styles.dialogText}>
        El vehículo no se ha entregado. La reserva queda cancelada; los importes emitidos y los recibos se conservan.
      </DialogDescription>
      <form className={styles.dialogForm} onSubmit={event=>{event.preventDefault();const value=reason.trim();if(!value)return;
        void onConfirm(value).then(ok=>{if(ok){setOpen(false);setReason('');}});}}>
        <label className="form-field" htmlFor={fieldId}><span>Motivo de la cancelación</span>
          <textarea id={fieldId} name="reason" required maxLength={2000} rows={3} autoFocus disabled={busy}
            value={reason} onChange={event=>setReason(event.target.value)}/></label>
        {error&&<p className="form-error" role="alert">{error}</p>}
        <div className={styles.dialogActions}>
          <Button type="button" variant="outline" disabled={busy} onClick={()=>{setOpen(false);setReason('');}}>Volver</Button>
          <Button type="submit" variant="destructive" disabled={busy||!reason.trim()}>{busy?'Cancelando…':'Confirmar cancelación'}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
