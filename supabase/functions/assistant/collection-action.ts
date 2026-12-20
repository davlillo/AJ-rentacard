// @ts-ignore Deno requires explicit TypeScript extensions.
import {folioOf,jobLabel,orderIdOf,plain} from './money-tools.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {loadDirectory,receivables,today} from './tools.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {createCollectionProposal,createProposal,inspectApply,inspectCollection,seal,validateApply,validateCollection} from './proposal.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {methodOf,money,readableDay,resolveAccount,validAmount,validDay,type ActionContext,type Outcome} from './expense-action.ts';

type Row=Record<string,unknown>;
const digits=(value:unknown):string=>String(value??'').replace(/\D/g,'').replace(/^0+/,'');
export interface Connection {url:string;anon:string;authorization:string;}

interface Operation {label:string;orderId?:string;reservationId?:string;customerId:string;}
async function operationOf(input:Row,context:ActionContext):Promise<Operation|{ask:string}|null> {
  const orderId=orderIdOf(input.trabajo);const directory=await loadDirectory(context.read);
  if(orderId) {const job=directory.orders.get(orderId);
    if(!job) return {ask:`No encontré el trabajo ${folioOf('OT',orderId)}. ¿Puede revisar el folio?`};
    if(job.internal_job||!job.customer_id) return {ask:'Ese trabajo es mantenimiento interno: no recibe cobros de clientes.'};
    return {label:jobLabel(directory,orderId),orderId,customerId:String(job.customer_id)};}
  if(digits(input.alquiler)) {
    const [rental]=await context.read.get(`reservations?select=id,folio_number,customer_id,customer_snapshot&folio_number=eq.${digits(input.alquiler)}&limit=1`);
    if(!rental) return {ask:'No encontré ese alquiler. ¿Puede revisar el folio?'};
    return {label:`${folioOf('ALQ',rental.folio_number)} · ${(rental.customer_snapshot as Row|undefined)?.name??'Cliente'}`,reservationId:String(rental.id),customerId:String(rental.customer_id)};}
  return null;
}
async function documentsOf(input:Row,operation:Operation|null,context:ActionContext):Promise<Row[]> {
  const rows=await receivables(context.read,today(),false);const wanted=digits(input.documentoFolio);
  if(wanted) return rows.filter(row=>digits(row.folio)===wanted);
  if(!operation) {const customer=plain(input.cliente);return customer.length>1?rows.filter(row=>plain(row.cliente).includes(customer)):[];}
  const raw=await context.read.rpc<Row[]>('receivables_at',{cutoff:today()});
  const ids=new Set(raw.filter(row=>operation.orderId?row.order_id===operation.orderId:row.reservation_id===operation.reservationId).map(row=>String(row.id)));
  return rows.filter(row=>ids.has(String(row.id)));
}
const documentList=(rows:Row[]):string=>rows.slice(0,8).map(row=>`- **${row.folio}** · ${row.cliente??'Cliente'} · ${row.descripcion??''} · debe ${money(row.saldo)}`).join('\n');

async function applyExisting(input:Row,document:Row,amount:number,date:string,context:ActionContext,connection:Connection):Promise<Outcome> {
  const year=`${Number(today().slice(0,4))-1}${today().slice(4)}`.replace(/-02-29$/,'-02-28');
  const diary=await context.read.rpc<Row>('cash_diary',{from_date:year,to_date:today(),account_filter:null});
  const receipt=((diary.rows as Row[]|undefined)??[]).find(row=>row.source_type==='receipt'&&digits(row.folio_number)===digits(input.reciboFolio));
  if(!receipt) return {ask:'No encontré ese recibo con dinero disponible. ¿Puede revisar el folio?'};
  const payload=validateApply({paymentId:String(receipt.id).replace(/^receipt:/,''),documentId:document.id,amount,date});
  const verified=await inspectApply(payload,connection.url,connection.anon,connection.authorization);
  const signed=await createProposal(payload,context.userId,context.secret);
  return {reply:'Este dinero ya estaba recibido: confirmar solo lo aplica al documento, no registra otro ingreso.',proposal:{...signed,summary:'Aplicar recibo existente',fields:[
    {label:'Cliente',value:String(document.cliente??'Cliente')},{label:'Documento',value:String(document.folio)},{label:'Recibo',value:folioOf('REC',verified.payment.folio_number)},
    {label:'Disponible del recibo',value:money(verified.receipt.unapplied_amount)},{label:'Importe a aplicar',value:money(amount)},{label:'Fecha',value:readableDay(date)},
    {label:'Saldo después',value:money(Number(document.saldo)-amount)}]}};
}
export async function proposeCollection(input:Row,context:ActionContext,connection:Connection):Promise<Outcome> {
  const amount=validAmount(input.amount??input.importe),date=validDay(input.date??input.fecha);
  if(!amount) return {ask:'¿Cuánto pagó el cliente?'};
  if(!date) return {ask:'¿Qué fecha tiene el cobro? No puede ser futura.'};
  const operation=input.documentoFolio?null:await operationOf(input,context);
  if(operation&&'ask' in operation) return operation;
  const issued=await documentsOf(input,operation,context), documents=issued.filter(row=>Number(row.saldo)>0);
  if(!documents.length&&!operation&&(input.cliente||issued.length)) return {ask:`**${issued[0]?.cliente??input.cliente}** no tiene ningún importe con saldo. Si es un pago adelantado, dígame de qué trabajo o alquiler es. Si ya estaba anotado, no hace falta registrarlo otra vez.`};
  if(!documents.length&&!operation) return {ask:'¿De qué trabajo, alquiler o documento es el cobro? Puede darme el folio, la placa o el nombre del cliente.'};
  if(documents.length>1) return {ask:`Hay varios documentos con saldo. ¿A cuál lo aplico?\n\n${documentList(documents)}`};
  const document=documents[0];
  if(document&&Number(document.saldo)<amount) return {ask:`**${document.folio}** solo tiene ${money(document.saldo)} de saldo y el cobro es de ${money(amount)}. ¿Registro ${money(document.saldo)} o el importe es otro?`};
  if(document&&input.reciboFolio) return applyExisting(input,document,amount,date,context,connection);
  const method=methodOf(input.method??input.medio);
  if(!method) return {ask:'¿Cómo pagó el cliente: efectivo, transferencia o tarjeta?'};
  const account=await resolveAccount(context.read,input.account??input.cuenta,method,context.userText);if('ask' in account) return account;
  const basics=[{label:'Importe',value:money(amount)},{label:'Medio de pago',value:method},{label:'Entra a',value:account.account},{label:'Fecha',value:readableDay(date)}];
  if(!document&&operation) {
    if(await context.read.rpc<boolean>('has_permission',{permission:'expenses.write'})!==true) throw new Error('PERMISSION_DENIED');
    const payload={customerId:operation.customerId,amount:amount.toFixed(2),date,...(operation.orderId?{orderId:operation.orderId}:{reservationId:operation.reservationId}),method,account:account.account,reference:`Cobro ${date}`};
    const signed=await seal('receipt',payload,context.userId,context.secret);
    return {reply:issued.length?`**${operation.label}** ya está pagado por completo. Confirme solo si el cliente volvió a pagar: entra como **anticipo** y queda a su favor.`:'Todavía no hay un importe emitido a este cliente, así que el dinero entra como **anticipo** y queda a su favor.',proposal:{...signed,summary:'Registrar anticipo',fields:[{label:'Corresponde a',value:operation.label},...basics]}};
  }
  const inspected=await inspectCollection(String(document.id),amount,date,connection.url,connection.anon,connection.authorization);
  const payload=validateCollection({documentId:document.id,customerId:inspected.current_customer_id??inspected.customer_id,amount,date,method,account:account.account});
  const signed=await createCollectionProposal(payload,context.userId,context.secret);
  return {reply:'Revise el cobro y confírmelo para registrarlo.',proposal:{...signed,summary:'Registrar cobro',fields:[{label:'Cliente',value:String(document.cliente??'Cliente')},
    {label:'Documento',value:[document.folio,document.descripcion].filter(Boolean).join(' · ')},...basics,{label:'Debe ahora',value:money(inspected.balance)},{label:'Quedará debiendo',value:money(Number(inspected.balance)-amount)}]}};
}
