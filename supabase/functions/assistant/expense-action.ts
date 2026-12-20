// @ts-ignore Deno requires explicit TypeScript extensions.
import {budgetVersusActual,folioOf,jobLabel,orderIdOf,plain} from './money-tools.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {loadDirectory,today,type Reader} from './tools.ts';
// @ts-ignore Deno requires explicit TypeScript extensions.
import {seal,type ProposalAction} from './proposal.ts';

type Row=Record<string,unknown>;
export interface Field {label:string;value:string;}
export interface Proposal {id:string;token:string;summary:string;fields:Field[];}
// Either a question for the person (nothing can be proposed yet) or a frozen proposal to confirm.
export type Outcome={ask:string}|{reply:string;proposal:Proposal};
export interface ActionContext {read:Reader;userId:string;secret:string;userText:string;}

export const money=(value:unknown):string=>`$${Number(value??0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const METHODS=['Efectivo','Transferencia','Tarjeta'];
const CREDIT='Crédito';
const DEFAULT_ACCOUNT='Caja principal';
const text=(value:unknown,max=200):string=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';

export function validAmount(value:unknown):number|null {
  const amount=typeof value==='string'?Number(value.replace(/[$,\s]/g,'')):value;
  return typeof amount==='number'&&Number.isFinite(amount)&&amount>0&&amount<1e10&&Math.abs(amount*100-Math.round(amount*100))<1e-6?Math.round(amount*100)/100:null;
}
export function validDay(value:unknown,day=today()):string|null {
  if(value===undefined||value===null||value==='') return day;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value||value>day) return null;
  return value;
}
export const readableDay=(day:string):string=>new Intl.DateTimeFormat('es-SV',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).format(new Date(day));
export function methodOf(value:unknown,credit=false):string|null {
  return [...METHODS,...(credit?[CREDIT]:[])].find(method=>plain(method)===plain(value))??null;
}
// An account is accepted when the business already uses it or the person wrote it. With none given, the last one
// used with that method is offered: the person still sees it in the card before confirming.
export async function resolveAccount(read:Reader,typed:unknown,method:string,userText:string):Promise<{account:string}|{ask:string}> {
  const name=text(typed);
  if(name&&plain(userText).includes(plain(name))) return {account:name};
  const groups=await Promise.all([read.get('expenses?select=account,method,date&order=date.desc&limit=200'),read.get('customer_payments?select=account,method,date:paid_on&order=paid_on.desc&limit=200')]);
  const uses=groups.flat().filter(use=>typeof use.account==='string'&&use.account.trim());
  const known=[...new Set([DEFAULT_ACCOUNT,...uses.map(use=>String(use.account).trim())])];
  const match=name?known.find(account=>plain(account)===plain(name)):undefined;
  if(match) return {account:match};
  // A transfer or a card once recorded in the cash box is a mistake, not a habit to repeat.
  const last=uses.filter(use=>use.method===method&&(method==='Efectivo'||String(use.account).trim()!==DEFAULT_ACCOUNT)).sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0];
  if(!name&&last) return {account:String(last.account).trim()};
  if(!name&&method==='Efectivo') return {account:DEFAULT_ACCOUNT};
  return {ask:`¿En qué caja o cuenta lo registro? Las que ya usa el negocio: ${known.slice(0,12).join(', ')}.`};
}

interface Destination {relation:Row;label:string;note:string;}
// Where the expense falls in the budget. It is never guessed: without one clear line the person chooses.
function destinationOf(input:Row,execution:Row):Destination|{ask:string} {
  const lines=(execution.lines as Row[]|undefined)??[];const outside=plain(input.sinPartida);
  if(outside==='adicional') {
    if(execution.internal) return {ask:'El mantenimiento interno no se le cobra a un cliente. ¿Lo asume el negocio o va en una partida?'};
    const price=validAmount(input.precioCliente);
    if(!price) return {ask:'Es un adicional para el cliente. ¿Cuánto se le va a cobrar por él?'};
    return {relation:{kind:'extra',price:price.toFixed(2)},label:`Adicional para el cliente · precio ${money(price)}`,note:'Crea una nueva versión del presupuesto que el cliente debe aprobar.'};
  }
  if(outside==='negocio') return {relation:{kind:'business'},label:'Fuera del presupuesto · lo asume el negocio',note:'Baja la ganancia del trabajo.'};
  if(outside==='decidir'||!lines.length) return {relation:{kind:'review'},label:lines.length?'Por decidir':'El trabajo no tiene presupuesto · por decidir',note:'Queda en «Falta decidir» hasta que se relacione.'};
  const wanted=plain(input.partida);const number=/^\d+$/.test(wanted)?Number(wanted)-1:-1;
  const matches=!wanted?[]:number>=0&&lines[number]?[number]:lines.map((line,index)=>({index,name:plain(line.description)}))
    .filter(({name})=>name.includes(wanted)||wanted.includes(name)).map(({index})=>index);
  if(matches.length!==1) return {ask:questionAboutLine(execution,lines)};
  const line=lines[matches[0]];const left=!Number(line.planned)?null:Math.round((Number(line.planned)-Number(line.actual))*100)/100;
  const after=left===null?null:Math.round((left-(validAmount(input.importe)??0))*100)/100;
  return {relation:{kind:'line',estimateId:execution.quoteId,lineIndex:matches[0]},label:String(line.description),
    note:after===null?'La partida no tiene costo previsto.':after<0?`Pasa ${money(-after)} de lo previsto en la partida.`:`Quedan ${money(after)} de los ${money(line.planned)} previstos.`};
}
function questionAboutLine(execution:Row,lines:Row[]):string {
  const options=lines.map((line,index)=>`${index+1}. **${line.description}** — ${!Number(line.planned)?`sin costo previsto${Number(line.actual)?`, gastado ${money(line.actual)}`:''}`:`${money(line.actual)} de ${money(line.planned)} previstos`}`);
  return [`¿A qué parte del presupuesto de ${folioOf('OT',execution.orderId)} corresponde?`,'',...options,'',
    execution.internal?'Si no estaba previsto, dígame que lo asume el negocio.':'Si no estaba previsto, dígame si es un **adicional** (y cuánto se le cobra al cliente) o si lo **asume el negocio**.'].join('\n');
}

const CENTERS:Record<string,{id:string;category:string;label:string}>={administracion:{id:'administration',category:'Administración',label:'Administración'},alquileres:{id:'rental',category:'Renta',label:'Alquileres en general'},taller:{id:'workshop',category:'Taller',label:'Taller · trabajo por asociar'}};
async function propose(context:ActionContext,action:ProposalAction,payload:Row,summary:string,fields:(Field|null)[],reply:string):Promise<Outcome> {
  const signed=await seal(action,payload,context.userId,context.secret);
  return {reply,proposal:{...signed,summary,fields:fields.filter((field):field is Field=>field!==null&&!!field.value)}};
}
export async function proposeExpense(input:Row,context:ActionContext):Promise<Outcome> {
  const amount=validAmount(input.importe),concept=text(input.concepto),date=validDay(input.fecha);
  if(!amount) return {ask:'¿De cuánto fue el gasto?'};
  if(!concept) return {ask:'¿Qué se compró o se pagó?'};
  if(!date) return {ask:'¿Qué fecha tiene el gasto? No puede ser futura.'};
  const method=methodOf(input.medio,true);
  if(!method) return {ask:'¿Cómo se pagó: efectivo, transferencia, tarjeta o a crédito con el proveedor?'};
  const center=CENTERS[plain(input.destino)];const orderId=orderIdOf(input.trabajo);
  if(!orderId&&!center) return {ask:'¿A qué trabajo corresponde el gasto? Deme el folio OT, la placa o el cliente; o dígame si es de administración o de alquileres en general.'};
  if(await context.read.rpc<boolean>('has_permission',{permission:'expenses.write'})!==true) throw new Error('PERMISSION_DENIED');
  if(!orderId&&method===CREDIT) return {ask:'Una compra a crédito debe ir en un trabajo del taller. ¿Cuál es el folio OT?'};
  const account=method===CREDIT?{account:''}:await resolveAccount(context.read,input.cuenta,method,context.userText);
  if('ask' in account) return account;
  const common={concept,amount:amount.toFixed(2),date,method,account:account.account,support:text(input.comprobante)};
  const basics:(Field|null)[]=[{label:'Concepto',value:concept},{label:'Importe',value:money(amount)},{label:'Medio de pago',value:method},{label:'Sale de',value:account.account},{label:'Fecha',value:readableDay(date)}];
  if(!orderId) return propose(context,'general_expense',{...common,category:center.category,costCenterId:center.id},'Registrar gasto',[...basics,{label:'Destino',value:center.label}],'Revise el gasto y confírmelo para registrarlo.');
  const [rows,directory]=await Promise.all([context.read.rpc<Row[]>('budget_execution',{order_id:orderId}),loadDirectory(context.read)]);
  if(!rows[0]) return {ask:`No encontré el trabajo ${folioOf('OT',orderId)}. ¿Puede revisar el folio?`};
  const supplier=text(input.proveedor);
  if(method===CREDIT&&!supplier) return {ask:'¿A qué proveedor se le queda debiendo?'};
  const destination=destinationOf(input,rows[0]);if('ask' in destination) return destination;
  const payload={...common,orderId,category:'Taller',relation:destination.relation,...(supplier?{supplier}:{})};
  return propose(context,'expense',payload,method===CREDIT?'Registrar compra a crédito':'Registrar gasto',[{label:'Trabajo',value:jobLabel(directory,orderId)},...basics,
    supplier?{label:'Proveedor',value:supplier}:null,{label:'Va en',value:destination.label},{label:'Efecto',value:destination.note},
    method===CREDIT?{label:'Caja',value:'No sale dinero hoy; queda por pagar al proveedor.'}:null],'Revise el gasto y confírmelo para registrarlo.');
}
// After saving, the answer says how that job stands now, read again from the database.
export async function expenseResult(read:Reader,payload:Row):Promise<string> {
  const saved=`Listo, registré **${money(payload.amount)}** por «${payload.concept}».`;
  if(!payload.orderId) return `${saved} Ya aparece en el Libro diario.`;
  try {
    const [rows,directory]=await Promise.all([read.rpc<Row[]>('budget_execution',{order_id:payload.orderId}),loadDirectory(read)]);
    const now=budgetVersusActual(rows[0],directory);
    return `${saved}\n\n${folioOf('OT',payload.orderId)} lleva gastado **${money(now.gastado)}**${now.costo_previsto==null?'':` de ${money(now.costo_previsto)} previstos`}${now.ganancia_hasta_hoy==null?'':`; ganancia hasta hoy **${money(now.ganancia_hasta_hoy)}**`}.`;
  } catch {return saved;}
}
