import {folio} from './folios';

const DAY=new Intl.DateTimeFormat('es-SV',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
// One way to write a day on every screen: 19 dic 2026.
export function shortDay(value:string|null|undefined):string{
  const iso=/^\d{4}-\d{2}-\d{2}/.exec(value??'')?.[0];
  return iso?DAY.format(new Date(iso+'T12:00:00Z')).replaceAll(' de ',' ').replaceAll('.',''):value??'';
}

// The database writes the concept of an issued amount with internal words; the stored text never
// changes because it is the customer's document, so it is translated only where it is read.
export function documentConcept(description:string):string{
  const scope=description.match(/^Alcance aprobado (OT-\d+) V\d+$/);
  if(scope)return `Presupuesto aprobado del trabajo ${folio('OT',scope[1])}`;
  const rental=description.match(/^Alquiler (\d{4}-\d{2}-\d{2}) al (\d{4}-\d{2}-\d{2})(.*)$/);
  return rental?`Alquiler del ${shortDay(rental[1])} al ${shortDay(rental[2])}${rental[3]}`:description;
}
export function dueLabel(document:{balance:number|string;days_overdue?:number}):string{
  if(Number(document.balance)<=0)return 'Pagado';
  const late=Number(document.days_overdue??0);
  return late>0?`Venció hace ${late} ${late===1?'día':'días'}`:'Por vencer';
}
// The only two movements the database keeps between a receipt and an issued amount.
export const applicationLabel=(kind:string):string=>kind==='Reverso'?'Cobro retirado':'Cobro usado';
