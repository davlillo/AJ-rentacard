// Client-facing grouping of a quote. It carries the same split the operator already sees
// on screen (parts vs labor), so the document sent to the client can show them apart
// without computing a different total.
export interface PriceLine {
  description:string;quantity:number;unitPrice:number;amount:number;kind?:string;
}
export interface QuoteGroup<T> {key:string;label:string;lines:T[];subtotal:number;}
export interface QuoteGrouping<T> {groups:QuoteGroup<T>[];split:boolean;}

// The server restricts the line kind to these four values. Anything else falls into
// "Otros costos" so no amount disappears from the split.
const labels:Record<string,string>={Material:'Repuestos y materiales',Trabajo:'Mano de obra',
  Tercero:'Servicios externos',Indirecto:'Otros costos'};
const order=['Material','Trabajo','Tercero','Indirecto'];
const cents=(value:number)=>Math.round(Number(value)*100);

export function quoteKindGroups<T extends PriceLine>(lines:T[]):QuoteGrouping<T>{
  // A legacy version without a recognized kind keeps the single detail table it always had.
  const split=lines.some(line=>!!line.kind&&labels[line.kind]!==undefined);
  if(!split)return{groups:[{key:'all',label:'Detalle del servicio',lines,
    subtotal:lines.reduce((sum,line)=>sum+cents(line.amount),0)/100}],split:false};
  const groups=new Map<string,QuoteGroup<T>>();
  for(const line of lines){
    const key=line.kind&&labels[line.kind]?line.kind:'Indirecto';
    const group=groups.get(key)??{key,label:labels[key],lines:[],subtotal:0};
    group.lines.push(line);group.subtotal+=cents(line.amount);groups.set(key,group);
  }
  return{groups:[...groups.values()].map(group=>({...group,subtotal:group.subtotal/100}))
    .sort((left,right)=>order.indexOf(left.key)-order.indexOf(right.key)),split:true};
}
