import type {CaseFile} from '../lib/supabase/cases';

// "Agregar extra al cliente" keeps two prices apart: the internal cost recorded in
// workshop_costs (what the shop paid) and the client price written in the estimate
// line. The cost never becomes collectible by itself; it needs a full-scope revision,
// the explicit customer approval and the canonical issuance of the delta.
export type ClientExtraKind='Material'|'Trabajo'|'Tercero'|'Indirecto';
export type ClientExtraState='sin-precio'|'pendiente-aprobacion'|'rechazado'|'aprobado'|'emitido';

export interface WorkshopClientExtra {
  costId:string;description:string;internalCost:number;quantity:number;
  clientUnitPrice:number|null;clientPrice:number|null;revision:number|null;
  state:ClientExtraState;hint:string;
}

export const clientExtraStateLabels:Record<ClientExtraState,string>={
  'sin-precio':'Falta indicar el precio al cliente',
  'pendiente-aprobacion':'Pendiente de aprobación del cliente',
  rechazado:'Revisión rechazada',
  aprobado:'Aprobado, falta emitir el importe',
  emitido:'Aprobado y emitido',
};

export const clientExtraAvailableKinds:ClientExtraKind[]=['Material','Trabajo','Tercero','Indirecto'];

export function isParentVersionConflict(message:string):boolean{
  return message.includes('PARENT_VERSION_CONFLICT')||message.includes('Existe una versión más reciente. Actualice el pliego.');
}

export function parentConflictRecovery(message:string,alreadyRefreshed:boolean):'automatic'|'manual'|'none'{
  return isParentVersionConflict(message)?(alreadyRefreshed?'manual':'automatic'):'none';
}

type QuoteLike=NonNullable<CaseFile['quotes']>[number];
type CostLike=NonNullable<CaseFile['costs']>[number];
type LineLike=QuoteLike['snapshot']['lines'][number];

const cents=(value:number)=>Math.round(Number(value)*100);
const money=(value:number)=>Number(cents(value)/100);
const sameCents=(left:number,right:number)=>cents(left)===cents(right);

function lineInternalCents(line:LineLike):number|null{
  if(line.unitCost===null||line.unitCost===undefined)return null;
  const unit=Number(line.unitCost);
  const quantity=Number(line.quantity);
  if(!Number.isFinite(unit)||!Number.isFinite(quantity))return null;
  return cents(unit*quantity);
}

// A cost is inside a version when the same description carries the same internal
// amount. That is how the operator can see which saved revision already priced it.
function carriesCost(line:LineLike,cost:CostLike):boolean{
  if(line.description.trim().toLowerCase()!==cost.description.trim().toLowerCase())return false;
  const internal=lineInternalCents(line);
  return internal!==null&&internal===cents(Number(cost.amount));
}

function latestRevision(quotes:QuoteLike[]):QuoteLike|undefined{
  return quotes.slice().sort((left,right)=>right.revision-left.revision)[0];
}

function carryingRevision(quotes:QuoteLike[],cost:CostLike):QuoteLike|undefined{
  return quotes.slice().sort((left,right)=>right.revision-left.revision)
    .find(quote=>quote.snapshot.lines.some(line=>carriesCost(line,cost)));
}

function clientLine(line:LineLike):{unitPrice:number;price:number}{
  const unitPrice=Number(line.unitPrice);
  const price=Number.isFinite(Number(line.price))?Number(line.price):money(unitPrice*Number(line.quantity));
  return{unitPrice,price:money(price)};
}

function issuedCents(file:CaseFile):number{
  return(file.documents??[]).reduce((sum,document)=>
    sum+cents(Number(document.scope_amount??document.amount)),0);
}

function stateFor(file:CaseFile,orderId:string,quotes:QuoteLike[],cost:CostLike):WorkshopClientExtra{
  const revision=carryingRevision(quotes,cost);
  const base:Omit<WorkshopClientExtra,'state'|'hint'>={
    costId:cost.id,description:cost.description,internalCost:money(Number(cost.amount)),
    quantity:Number(cost.quantity)||1,clientUnitPrice:null,clientPrice:null,revision:revision?.revision??null};
  if(!revision)return{...base,state:'sin-precio',
    hint:'El costo interno no se cobra solo. Use Agregar extra al cliente para indicar el precio y crear una revisión; apruébela y emita el importe en Cobros.'};
  const line=revision.snapshot.lines.find(candidate=>carriesCost(candidate,cost))!;
  const client=clientLine(line);
  base.clientUnitPrice=client.unitPrice;base.clientPrice=client.price;
  const latest=latestRevision(quotes);
  if(revision.status==='Rechazado')return{...base,state:'rechazado',
    hint:`La revisión ${revision.revision} con precio ${client.price} fue rechazada. Indique un nuevo precio y cree otra revisión.`};
  if(revision.status!=='Aprobado')return{...base,state:'pendiente-aprobacion',
    hint:latest&&latest.revision>revision.revision
      ?`La revisión ${revision.revision} con precio ${client.price} no es la última. Cree una nueva revisión que incluya este adicional y apruébela.`
      :`Precio al cliente ${client.price} en la revisión ${revision.revision}: falta registrar la aprobación del cliente.`};
  const order=file.orders?.find(candidate=>candidate.id===orderId);
  if(order?.active_estimate_id!==revision.id)return{...base,state:'pendiente-aprobacion',
    hint:`La revisión ${revision.revision} está aprobada pero no es el alcance vigente. Cree una revisión que lo incluya y apruébela.`};
  if(issuedCents(file)>=cents(Number(revision.snapshot.total)))return{...base,state:'emitido',
    hint:`Precio al cliente ${client.price} aprobado en la revisión ${revision.revision} y ya emitido.`};
  return{...base,state:'aprobado',
    hint:`Precio al cliente ${client.price} aprobado en la revisión ${revision.revision}: falta emitir el importe en Cobros.`};
}

export function workshopClientExtras(file:CaseFile,orderId:string):WorkshopClientExtra[]{
  const quotes=(file.quotes??[]).filter(quote=>quote.order_id===orderId);
  return(file.costs??[]).filter(cost=>cost.order_id===orderId&&cost.disposition==='Adicional autorizado')
    .map(cost=>stateFor(file,orderId,quotes,cost))
    .sort((left,right)=>left.description.localeCompare(right.description)||left.costId.localeCompare(right.costId));
}

function priceCents(value:string|number):number{
  if(typeof value==='number'){
    if(!Number.isFinite(value)||value<=0)throw new Error('Indique un precio al cliente mayor que cero.');
    const total=Math.round(value*100);
    if(Math.abs(value*100-total)>1e-6)throw new Error('Use como máximo dos decimales en el precio al cliente.');
    return total;
  }
  const raw=value.trim();
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw)||Number(raw)<=0)
    throw new Error('Indique un precio al cliente mayor que cero, con hasta dos decimales.');
  return Math.round(Number(raw)*100);
}

export interface ClientExtraInput {
  costId:string;clientUnitPrice:string|number;kind?:ClientExtraKind;reason?:string;
}

// Returns the payload for the canonical `execute_case_command('quote',…)` call. It copies
// the latest revision line by line (full scope), removes a previous line for the same
// cost when it was rejected, and appends exactly one line with the client unit price.
export function clientExtraQuotePayload(file:CaseFile,orderId:string,input:ClientExtraInput):Record<string,unknown>{
  const order=file.orders?.find(candidate=>candidate.id===orderId);
  if(!order)throw new Error('No se encontró el trabajo de taller.');
  if(order.status==='Entregado')throw new Error('El trabajo ya está entregado; no admite un adicional.');
  const cost=(file.costs??[]).find(candidate=>candidate.id===input.costId&&candidate.order_id===orderId);
  if(!cost)throw new Error('El costo no pertenece a este trabajo.');
  if(cost.disposition!=='Adicional autorizado')
    throw new Error('Clasifique el costo como "Adicional autorizado" antes de agregarlo al cliente.');
  const unitPriceCents=priceCents(input.clientUnitPrice);
  const quotes=(file.quotes??[]).filter(quote=>quote.order_id===orderId);
  const latest=latestRevision(quotes);
  const carrying=carryingRevision(quotes,cost);
  if(carrying&&carrying.status!=='Rechazado')
    throw new Error(`Este costo ya tiene precio al cliente en la revisión ${carrying.revision}. No se agrega dos veces.`);
  const copied=(latest?.snapshot.lines??[]).filter(line=>!carrying||!carriesCost(line,cost)).map(line=>({
    description:line.description,
    quantity:Number(line.quantity),
    unitPrice:Number(line.unitPrice),
    unitCost:line.unitCost===null||line.unitCost===undefined?null:Number(line.unitCost),
    kind:line.kind??'Indirecto',
  }));
  const quantity=Number(cost.quantity)>0?Number(cost.quantity):1;
  const knownUnit=Number(cost.unit_cost);
  const knownTotal=Number(cost.amount);
  const unitCost=Number.isFinite(knownUnit)&&sameCents(knownUnit*quantity,knownTotal)
    ?knownUnit:Math.round((knownTotal/quantity)*10000)/10000;
  const line={
    description:cost.description.trim(),quantity,unitPrice:unitPriceCents/100,
    unitCost:Math.round(unitCost*10000)/10000,kind:input.kind??'Material',
  };
  const reason=input.reason?.trim()||`Adicional al cliente: ${cost.description.trim()}`;
  // Keep the agreed base total intact and add exactly the client price. For a version
  // priced with a margin/markup method, the stored subtotal may not equal the sum of
  // its line prices; reconcile it through the discount instead of silently moving the
  // client's total. If the reconciliation would need a negative discount, the version
  // cannot be copied safely and the operator must build the revision in the editor.
  const copiedCents=copied.reduce((sum,line)=>sum+cents(line.quantity*line.unitPrice),0);
  // A rejected revision never became the agreed scope: re-pricing it starts from the
  // active approved version (or from the copied lines when there is none).
  const baseQuote=carrying?.status==='Rechazado'&&latest?.id===carrying.id
    ?quotes.find(quote=>quote.id===order.active_estimate_id&&quote.status==='Aprobado')
    :latest;
  const baseSubtotalCents=baseQuote?cents(Number(baseQuote.snapshot.subtotal)):copiedCents;
  const baseDiscountCents=baseQuote?cents(Number(baseQuote.snapshot.discount)):0;
  const discountCents=copiedCents-baseSubtotalCents+baseDiscountCents;
  if(discountCents<0)throw new Error('Esta versión no se puede copiar sin cambiar el importe acordado. Cree la revisión desde el editor del presupuesto.');
  if(discountCents>=copiedCents+unitPriceCents)
    throw new Error('El descuento de la versión no deja un importe positivo para el adicional.');
  return{orderId,parentId:latest?.id??null,reason,lines:[...copied,line],discount:money(discountCents/100)};
}
