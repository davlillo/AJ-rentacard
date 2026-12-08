import type {QuoteVersion} from '@/lib/supabase/estimates';

// A client-facing projection of one quote version. The scope never changes the stored
// version: "full" is the canonical document and the category scopes are printed views
// of the same lines. Internal costs and margins are not part of this module's output.
export type QuoteExportScope='full'|'materials'|'labor';

export type QuoteSnapshotLine={
  description:string;quantity:number;kind?:string;
  unitPrice?:number;price?:number;
};

export interface QuoteScopeInput {
  snapshot:{
    lines:readonly QuoteSnapshotLine[];
    subtotal:number;discount:number;total:number;
  };
}

export interface QuoteScopeLine {
  description:string;quantity:number;unitPrice:number;amount:number;kind?:string;
}

export interface QuoteScopeProjection {
  scope:QuoteExportScope;
  title:string;
  lines:QuoteScopeLine[];
  subtotal:number;discount:number;total:number;
}

export const quoteScopeLabels:Record<QuoteExportScope,string>={
  full:'Presupuesto completo',
  materials:'Solo materiales y repuestos',
  labor:'Solo mano de obra',
};

export const quoteScopeTitles:Record<QuoteExportScope,string>={
  full:'Presupuesto de servicio',
  materials:'Presupuesto de servicio · Materiales y repuestos',
  labor:'Presupuesto de servicio · Mano de obra',
};

export const quoteScopeFileSuffix:Record<QuoteExportScope,string>={
  full:'',materials:'-materiales',labor:'-mano-de-obra',
};

const cents=(value:number)=>Math.round(Number(value)*100);
const money=(value:number)=>Number(cents(value)/100);

function projectedLine(line:QuoteSnapshotLine):QuoteScopeLine{
  const quantity=Number(line.quantity);
  const unitPrice=Number(line.unitPrice??(Number(line.price)/quantity));
  return{description:line.description,quantity,kind:line.kind,
    unitPrice:Number.isFinite(unitPrice)?unitPrice:0,
    amount:Number.isFinite(Number(line.price))?money(Number(line.price)):
      money((Number.isFinite(unitPrice)?unitPrice:0)*quantity)};
}

// The server restricts the line kind to Material, Trabajo, Tercero and Indirecto.
// Only the two requested categories are printed in their own document; the rest stay
// in the complete one so no amount disappears.
function inScope(kind:string|undefined,scope:QuoteExportScope):boolean{
  if(scope==='full')return true;
  if(scope==='materials')return kind==='Material';
  return kind==='Trabajo';
}

// Disable an option that would print only the heading and an empty table. A legacy
// version without kinds can always be printed in full, but never as a category.
export function quoteScopeAvailability(quote:QuoteScopeInput):Record<QuoteExportScope,boolean>{
  const lines=quote.snapshot?.lines??[];
  return{
    full:lines.length>0,
    materials:lines.some(line=>line.kind==='Material'),
    labor:lines.some(line=>line.kind==='Trabajo'),
  };
}

export function quoteScopeProjection(quote:QuoteScopeInput,scope:QuoteExportScope='full'):QuoteScopeProjection{
  const source=quote.snapshot?.lines??[];
  const selected=source.filter(line=>inScope(line.kind,scope)).map(projectedLine);
  if(scope==='full'){
    // The canonical full document keeps the stored totals byte-for-byte, including a
    // legacy version whose lines do not add up the same way.
    return{scope,title:quoteScopeTitles.full,lines:selected,
      subtotal:Number(quote.snapshot.subtotal),discount:Number(quote.snapshot.discount),
      total:Number(quote.snapshot.total)};
  }
  if(!selected.length)throw new Error('Esta versión no tiene líneas para el alcance seleccionado.');
  const categoryCents=selected.reduce((sum,line)=>sum+cents(line.amount),0);
  const fullCents=cents(Number(quote.snapshot.subtotal));
  const discountCents=cents(Number(quote.snapshot.discount));
  // The stored discount is a fixed amount against the full scope. Distribute it in
  // cents by the category share so the category total is explicit and never invents
  // a different customer total for the full document.
  const discountShare=fullCents>0?Math.round(discountCents*categoryCents/fullCents):0;
  const shared=Math.min(Math.max(discountShare,0),categoryCents);
  return{scope,title:quoteScopeTitles[scope],lines:selected,subtotal:categoryCents/100,
    discount:shared/100,total:(categoryCents-shared)/100};
}
