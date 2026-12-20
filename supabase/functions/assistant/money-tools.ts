// Pure readings of the money of the business. They only reshape what the database already returned for
// the signed-in user: no request, no permission and no total of their own.
type Row=Record<string,unknown>;
export interface Directory {customers:ReadonlyMap<string,string>;vehicles:ReadonlyMap<string,string>;orders:ReadonlyMap<string,Row>;}

const cents=(value:unknown):number=>Math.round(Number(value??0)*100);
const dollars=(value:number):number=>value/100;
const total=(rows:readonly Row[],field:string):number=>dollars(rows.reduce((sum,row)=>sum+cents(row[field]),0));
export const plain=(value:unknown):string=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function folioOf(prefix:string,value:unknown):string{
  const digits=String(value??'').replace(/\D/g,'');return digits?`${prefix}-${digits.padStart(5,'0')}`:'Sin folio';
}
// The stored id of a job has no leading zeros, the folio on screen does.
export function orderIdOf(folio:unknown):string|null{
  const match=/^\s*(?:OT[-\s]*)?0*(\d+)\s*$/i.exec(String(folio??''));return match?`OT-${match[1]}`:null;
}
export function jobLabel(directory:Directory,orderId:unknown):string{
  const job=directory.orders.get(String(orderId));
  return [folioOf('OT',orderId),job?.service,directory.vehicles.get(String(job?.vehicle_id)),
    job?.internal_job?'Mantenimiento interno':directory.customers.get(String(job?.customer_id))].filter(Boolean).join(' · ');
}
function grouped(rows:readonly Row[],key:(row:Row)=>string):Row[]{
  const groups=new Map<string,Row[]>();
  for(const row of rows){const name=key(row);groups.set(name,[...(groups.get(name)??[]),row]);}
  return [...groups].map(([nombre,items])=>({nombre,entro:total(items,'inflow'),salio:total(items,'outflow'),movimientos:items.length}));
}
const methodOf=(row:Row):string=>String(row.method??'').trim()||'Sin especificar';

// Receipts have no area of their own: each linked amount belongs to the job or the rental it paid. What was
// given back later still entered through that same job, so only the unused money is an advance.
function byArea(rows:readonly Row[]):Row[]{
  const parts=rows.flatMap(row=>{
    if(row.source_type!=='receipt')return [{...row,area:row.area==='Renta'?'Alquileres':row.area==='Por aplicación'?'Reembolsos':row.area??'Sin área'}];
    const links=((row.links as Row[]|undefined)??[]).filter(link=>link.orderId||link.reservationId);
    const linked=links.reduce((sum,link)=>sum+cents(link.amount),0);const rest=Math.min(cents(row.inflow)-linked,links.length&&row.unapplied_amount!==undefined?cents(row.unapplied_amount):Infinity);
    const returned=cents(row.inflow)-linked-rest;
    return [...links.map((link,index)=>({inflow:index?link.amount:dollars(cents(link.amount)+returned),outflow:0,area:link.orderId?'Taller':'Alquileres'})),...(rest?[{inflow:dollars(rest),outflow:0,area:'Anticipo sin asociar'}]:[])];
  });
  return grouped(parts,row=>String(row.area)).map(({movimientos:_count,...area})=>area);
}
export function moneyOfPeriod(diary:Row,desde:string,hasta:string):Row{
  const rows=((diary.rows as Row[]|undefined)??[]).filter(row=>cents(row.inflow)||cents(row.outflow));
  const entro=total(rows,'inflow'),salio=total(rows,'outflow');
  return {desde,hasta,entro,salio,movimiento_neto:dollars(cents(entro)-cents(salio)),
    por_medio_de_pago:grouped(rows,methodOf),por_cuenta:grouped(rows,row=>String(row.account??'Cuenta por conciliar')),
    por_area:byArea(rows),
    cobros_sin_aplicar:total(rows.filter(row=>row.source_type==='receipt'),'unapplied_amount'),
    aclaracion:'El movimiento neto es dinero que entró menos dinero que salió. No es ganancia.'};
}
export interface MovementFilter {tipo?:string;medio?:string;buscar?:string;}
export function movements(diary:Row,directory:Directory,filter:MovementFilter,limit=60):Row{
  const wanted=plain(filter.buscar);
  const rows=((diary.rows as Row[]|undefined)??[]).map(row=>{
    const links=(row.links as Row[]|undefined)??[];const orders=[...new Set(links.map(link=>link.orderId).filter(Boolean))];
    const inflow=cents(row.inflow)>0,outflow=cents(row.outflow)>0;
    return {row,tipo:inflow?'Entrada':outflow?'Salida':'Entre cuentas',data:{fecha:row.date,tipo:inflow?'Entrada':outflow?'Salida':'Entre cuentas',
      concepto:row.concept,importe:Number(inflow?row.inflow:outflow?row.outflow:row.amount),medio:methodOf(row),cuenta:row.account??'Cuenta por conciliar',
      cliente:directory.customers.get(String(row.customer_id??'')),trabajos:orders.map(id=>jobLabel(directory,id)),
      ...(cents(row.unapplied_amount)?{sin_aplicar:Number(row.unapplied_amount)}:{}),...(row.linkable?{sin_trabajo_asociado:true}:{})}};
  }).filter(item=>(!filter.tipo||item.tipo===filter.tipo)&&(!filter.medio||plain(methodOf(item.row))===plain(filter.medio))
    &&(!wanted||plain(JSON.stringify(item.data)).includes(wanted)));
  return {cantidad:rows.length,total:dollars(rows.reduce((sum,item)=>sum+cents(item.data.importe),0)),
    mostrados:Math.min(rows.length,limit),movimientos:rows.slice(0,limit).map(item=>item.data)};
}
// The words of the screens (src/controladores/job-state.ts) for the short status of the database.
export function jobStateOf(status:unknown,approved:boolean):string{
  if(status==='Control de calidad')return 'Listo para entregar';
  if(status==='En proceso'||(status==='Diagnóstico'&&approved))return 'En trabajo';
  return status==='Diagnóstico'?'En diagnóstico':String(status??'');
}
// Same rule as the screens (src/controladores/expense-entry.ts): the estimated profit also discounts what
// the budget foresees and nobody has registered yet. A delivered job foresees nothing more.
function pendingSpend(row:Row):number{
  if(row.status==='Entregado')return 0;
  return dollars(((row.lines as Row[]|undefined)??[]).reduce((sum,line)=>sum+Math.max(0,cents(line.planned)-cents(line.actual)),0));
}
// Finished work with a purchased part that has no expense: the purchase was most likely never written down.
function unregisteredSpend(row:Row):number{
  if(row.internal||!['Control de calidad','Entregado'].includes(String(row.status)))return 0;
  return dollars(((row.lines as Row[]|undefined)??[]).filter(line=>['Material','Tercero'].includes(String(line.kind))&&!cents(line.actual))
    .reduce((sum,line)=>sum+cents(line.planned),0));
}
const profitOf=(row:Row):Row=>({falta_gastar_previsto:pendingSpend(row),ganancia_estimada:row.margin==null?null:dollars(cents(row.margin)-cents(pendingSpend(row)))});
// Profit: agreed price minus every recorded expense of the job, paid or still owed to a supplier.
export function jobProfits(rows:readonly Row[],directory:Directory):Row{
  const jobs=rows.map(row=>({trabajo:jobLabel(directory,row.orderId),estado:jobStateOf(row.status,row.quoteStatus==='Aprobado'),presupuesto:row.quoteStatus??'Sin presupuesto',interno:!!row.internal,
    precio_acordado:row.price,costo_previsto:row.budgeted,gastado:row.actual,se_paso_por:row.budgeted==null?null:dollars(Math.max(0,cents(row.actual)-cents(row.budgeted))),...profitOf(row),
    aprobado_sin_emitir:row.unbilled,por_cobrar_emitido:row.receivable,debe_a_proveedores:row.supplierPending}));
  const sold=rows.filter(row=>!row.internal&&row.quoteStatus==='Aprobado');
  return {totales:{trabajos_aprobados:sold.length,precio_acordado:total(sold,'price'),gastado:total(sold,'actual'),
    falta_gastar_previsto:dollars(sold.reduce((sum,row)=>sum+cents(pendingSpend(row)),0)),
    ganancia_estimada:dollars(sold.reduce((sum,row)=>sum+cents(row.price)-cents(row.actual)-cents(pendingSpend(row)),0)),aprobado_sin_emitir:total(rows,'unbilled'),
    debe_a_proveedores:total(rows,'supplierPending')},trabajos:jobs};
}
function costRow(cost:Row):Row{
  return {concepto:cost.description,importe:cost.amount,fecha:cost.date,medio:cost.method??'Sin especificar',cuenta:cost.account,proveedor:cost.supplier,
    ...(cents(cost.owed)?{se_debe_al_proveedor:cost.owed}:cost.method==='Crédito'?{ya_se_pago_al_proveedor:true}:{})};
}
const OUTSIDE:Record<string,string>={proposed:'Adicional por aprobar del cliente',additional:'Adicional',business:'Lo asume el negocio',review:'Falta decidir a qué corresponde'};
export function budgetVersusActual(row:Row,directory:Directory):Row{
  const lines=(row.lines as Row[]|undefined)??[],outside=(row.outside as Row[]|undefined)??[];
  return {trabajo:jobLabel(directory,row.orderId),estado:jobStateOf(row.status,row.quoteStatus==='Aprobado'),presupuesto:row.quoteFolio?`${folioOf('PRE',row.quoteFolio)} versión ${row.revision}`:'Sin presupuesto',
    estado_presupuesto:row.quoteStatus,precio:row.price,costo_previsto:row.budgeted,gastado:row.actual,...profitOf(row),
    emitido_al_cliente:row.billed,por_cobrar_emitido:row.receivable,aprobado_sin_emitir:row.unbilled,debe_a_proveedores:row.supplierPending,
    partidas:lines.map((line,index)=>({numero:index+1,partida:line.description,cantidad:line.quantity,precio_cliente:line.price,previsto:line.planned,gastado:line.actual,
      queda:line.planned==null?null:dollars(cents(line.planned)-cents(line.actual)),gastos:((line.costs as Row[]|undefined)??[]).map(costRow)})),
    fuera_del_presupuesto:outside.map(cost=>({...costRow(cost),situacion:OUTSIDE[String(cost.group)]??'Por revisar',...(cost.proposedPrice!=null?{precio_propuesto_al_cliente:cost.proposedPrice}:{})}))};
}
export function supplierDebts(rows:readonly Row[],directory:Directory):Row{
  // A purchase split between lines appears once per line: by its id it is owed only once.
  const unique=[...new Map(rows.flatMap(row=>[...((row.lines as Row[]|undefined)??[]).flatMap(line=>(line.costs as Row[]|undefined)??[]),...((row.outside as Row[]|undefined)??[])]
    .filter(cost=>cents(cost.owed)>0).map(cost=>[String(cost.id),{proveedor:cost.supplier??'Proveedor sin nombre',compra:cost.description,fecha:cost.date,se_debe:cost.owed,trabajo:jobLabel(directory,row.orderId)}] as const))).values()];
  return {total_por_pagar:total(unique,'se_debe'),compras:unique};
}
const rentalLabel=(row:Row):string=>[folioOf('ALQ',row.folio),row.plate,row.customer].filter(Boolean).join(' · ');
// What every customer owes: issued balances plus agreed work and rentals that nobody issued yet.
export function amountsOwed(documents:readonly Row[],rows:readonly Row[],rentals:readonly Row[],directory:Directory):Row{
  const unissued=[...rows.filter(row=>cents(row.unbilled)).map(row=>({cliente:directory.customers.get(String(directory.orders.get(String(row.orderId))?.customer_id)),operacion:jobLabel(directory,row.orderId),importe:Number(row.unbilled)})),
    ...rentals.map(row=>({cliente:row.customer,operacion:rentalLabel(row),importe:Number(row.amount)}))];
  const emitido=total(documents,'saldo'),sinEmitir=total(unissued,'importe');
  return {total_que_deben:dollars(cents(emitido)+cents(sinEmitir)),ya_emitido:emitido,vencido:total(documents.filter(row=>Number(row.dias_vencido)>0),'saldo'),acordado_sin_emitir:sinEmitir,
    documentos_con_saldo:documents,falta_emitir:unissued};
}
export function moneyToReview(rows:readonly Row[],rentals:readonly Row[],directory:Directory):Row{
  const reviewed=rows.map(row=>{const outside=(row.outside as Row[]|undefined)??[],lines=(row.lines as Row[]|undefined)??[];
    return {trabajo:jobLabel(directory,row.orderId),aprobado_sin_emitir:Number(row.unbilled??0),
      gastos_sin_relacionar:total(outside.filter(cost=>cost.group==='review'),'amount'),
      gastado_de_mas:dollars(lines.reduce((sum,line)=>sum+Math.max(0,line.planned==null?0:cents(line.actual)-cents(line.planned)),0)),
      terminado_sin_registrar_gasto:unregisteredSpend(row),debe_a_proveedores:Number(row.supplierPending??0)};})
    .filter(item=>item.terminado_sin_registrar_gasto||item.aprobado_sin_emitir||item.gastos_sin_relacionar||item.gastado_de_mas||item.debe_a_proveedores);
  // A reservation that has not left yet is not late money.
  const uncharged=rentals.filter(row=>row.handedOver).map(row=>({alquiler:rentalLabel(row),estado:row.state,sin_emitir:Number(row.amount)}));
  const fields=['aprobado_sin_emitir','gastos_sin_relacionar','gastado_de_mas','terminado_sin_registrar_gasto','debe_a_proveedores'] as const;
  const totales=Object.fromEntries(fields.map(field=>[field,{trabajos:reviewed.filter(item=>item[field]).length,importe:total(reviewed,field)}]));
  return {cantidad:reviewed.length+uncharged.length,totales,trabajos:reviewed,alquileres_sin_cobrar:uncharged,
    aclaracion:'gastado_de_mas suma solo las partidas que se pasaron, sin restar lo que se ahorró en otras.'};
}
