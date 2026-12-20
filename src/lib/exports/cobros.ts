import {documentConcept} from '@/controladores/document-concept';
import * as XLSX from 'xlsx';
import type {Receivable,CustomerPayment,PaymentApplication} from '@/lib/supabase/billing';
import {sheet,dateCell,filename} from './excel';
export function exportCobros(data:{documents:Receivable[];payments:CustomerPayment[];applications:PaymentApplication[]},date:string){
 const wb=XLSX.utils.book_new();const {documents,payments,applications}=data;
 const balances=new Map<string,{name:string;amount:number}>();for(const d of documents){const key=d.current_customer_id||d.customer_id;const row=balances.get(key)??{name:d.customer_snapshot?.name??key,amount:0};row.amount+=Number(d.balance);balances.set(key,row);}
 XLSX.utils.book_append_sheet(wb,sheet(['Concepto','Importe'],[['Documentos emitidos',documents.reduce((s,d)=>s+Number(d.amount),0)],['Pagos recibidos',payments.reduce((s,p)=>s+Number(p.amount),0)],['Aplicaciones',applications.reduce((s,a)=>s+Number(a.amount),0)],['Saldo pendiente',documents.reduce((s,d)=>s+Number(d.balance),0)]],[],[1]),'Resumen');
 XLSX.utils.book_append_sheet(wb,sheet(['Folio','Cliente','Emisión','Vencimiento','Concepto','Importe','Saldo'],documents.map(d=>[d.folio_number??d.id,d.customer_snapshot?.name??'',dateCell(d.issued_on),dateCell(d.due_on),documentConcept(d.description),Number(d.amount),Number(d.balance)]),[2,3],[5,6]),'Documentos');
 XLSX.utils.book_append_sheet(wb,sheet(['Folio','Cliente ID','Fecha','Medio','Cuenta','Referencia','Importe'],payments.map(p=>[p.folio_number??p.id,p.customer_id,dateCell(p.paid_on),p.method,p.account,p.reference,Number(p.amount)]),[2],[6]),'Pagos');
 XLSX.utils.book_append_sheet(wb,sheet(['Fecha','Pago','Documento','Tipo','Importe','Motivo'],applications.map(a=>[dateCell(a.effective_on),payments.find(p=>p.id===a.payment_id)?.folio_number??a.payment_id,documents.find(d=>d.id===a.document_id)?.folio_number??a.document_id,a.kind,Number(a.amount),a.reason]),[0],[4]),'Aplicaciones');
 XLSX.utils.book_append_sheet(wb,sheet(['Cliente','Saldo'],[...balances.values()].map(b=>[b.name,b.amount]),[],[1]),'Saldo por cliente');
 return {workbook:wb,filename:filename('cobros',date)};
}
