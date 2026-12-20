import type {CaseFile,CaseOrder} from '../lib/supabase/cases';
import {operationMoney} from './operation-money';
import {budgetAdditionalItems} from './budget-draft';

// The folio has six customer stages and three internal ones. "Trabajo" is the stage
// where the tasks and the progress notes are registered while the job is done; the
// tasks stay optional and never block the delivery.
export type WorkshopSection='summary'|'diagnosis'|'budget'|'approval'|'work'|'collections'|'delivery'|'documents';
export interface WorkshopStage {key:WorkshopSection;label:string;complete:boolean;current:boolean;evidence?:string;}

const sectionKeys:WorkshopSection[]=['summary','diagnosis','budget','approval','work','collections','delivery','documents'];

export function workshopSection(value:string|null):WorkshopSection{
  // Every legacy URL keeps resolving. The task board and the old work labels now
  // point at the "Trabajo" stage, which holds their content again.
  const aliases:Record<string,WorkshopSection>={
    Resumen:'summary','Recepción':'diagnosis','Diagnóstico':'diagnosis','Ingreso y diagnóstico':'diagnosis',
    Presupuesto:'budget',Presupuestos:'budget','Costos previstos y presupuesto':'budget','Costos y presupuesto':'budget','Aprobación':'approval','Aprobación del cliente':'approval',
    Trabajo:'work','Avance del trabajo':'work',Tareas:'work',tasks:'work',
    // What was spent is read next to the budget, in the work stage; what the customer pays, in Cobros.
    Costos:'work','Trabajo y costos reales':'work','Cargos y abonos':'collections',Cuentas:'collections',Cobros:'collections',
    Salida:'delivery',Entrega:'delivery','Fotos y documentos':'documents',
  };
  const key=value??'';
  return sectionKeys.includes(key as WorkshopSection)?key as WorkshopSection:aliases[key]??'summary';
}

// A restricted or internal journey can point at a section its own circles do not
// carry. The internal journey sells nothing: its budget, the decision about it and its
// costs are all read in the work stage.
export function resolvedSection(section:WorkshopSection,job:CaseOrder):WorkshopSection{
  if(job.internal_job&&['budget','approval','collections'].includes(section))return 'work';
  return section;
}

export function workshopPipeline(file:CaseFile,job:CaseOrder,financialAllowed=true){
  const financial=file.financialAccess&&financialAllowed;
  const quotes=(financial?file.quotes??[]:[]).filter(quote=>quote.order_id===job.id).sort((a,b)=>b.revision-a.revision);
  const latest=quotes[0];
  // Approval belongs to the explicitly active scope, not any historic approval.
  const approved=quotes.find(quote=>quote.id===job.active_estimate_id&&quote.status==='Aprobado');
  // Reception is the persisted inspection, not the status label: a new folio is born
  // in "Diagnóstico" and would otherwise skip its own first stage.
  const diagnosed=(file.inspections??[]).some(inspection=>inspection.order_id===job.id);
  const delivered=job.status==='Entregado';
  const budgeted=!!latest?.snapshot.lines.length;
  const decided=!!approved&&latest?.id===approved.id;
  const documents=financial?file.documents??[]:[];
  const issued=documents.some(document=>Number(document.scope_amount)>0);
  const outstanding=issued&&documents.some(document=>Number(document.scope_balance)>0);
  const amounts=financial&&!job.internal_job?workshopMoney(file,job.id):null;
  // Settlement is scoped documentary evidence, not proof of work or physical delivery. An unknown
  // agreed scope never completes collections: a paid document alone cannot assert there is nothing
  // left to issue when no approved scope exists.
  const settled=decided&&issued&&documents.every(document=>document.scope_amount!=null&&document.scope_balance!=null&&
    Number.isFinite(Number(document.scope_amount))&&Number(document.scope_amount)>=0&&
    Number(document.scope_balance)===0)&&amounts?.unbilled===0;
  // The work stage closes with explicit persisted work evidence: the completion
  // command (status "Control de calidad") or the delivery. Payment/issuance does not
  // finish the work, and open tasks never decide it.
  const finished=delivered||job.status==='Control de calidad';
  // The server does not deliver an internal job while its own budget waits for a decision.
  const internalPending=job.internal_job&&!delivered&&latest?.status==='Borrador';
  const workComplete=finished&&!internalPending;
  const collectionEvidence=!financial?'Información financiera restringida.':
    outstanding?'Saldo pendiente del importe emitido.':settled?'Importe emitido sin saldo pendiente.':
    amounts?.unbilled?'Trabajo acordado con importe pendiente de emitir.':
    issued?'Cobros del importe emitido por revisar.':'Sin importe a cobrar emitido.';
  // A budget prepared before the inspection never sends the operator back: the journey follows the
  // budget, and the missing inspection stays announced here and among the delivery checks.
  const mustInspect=!diagnosed&&(job.internal_job||!budgeted);
  // The recommendation is always a stage the journey renders; a delivered job closes it.
  const current:WorkshopSection|null=delivered?null:mustInspect?'diagnosis':job.internal_job?
    (workComplete?'delivery':'work'):!budgeted?'budget':!decided?'approval':!workComplete?'work':settled?'delivery':'collections';
  const definitions:[WorkshopSection,string,boolean][]=job.internal_job
    ?[['diagnosis','Ingreso y diagnóstico',diagnosed],['work','Trabajo',workComplete],
      ['delivery','Entrega',delivered]]
    :[['diagnosis','Ingreso y diagnóstico',diagnosed],['budget','Costos y presupuesto',budgeted],
      ['approval','Aprobación',decided],['work','Trabajo',workComplete],['collections','Cobros',settled],
      ['delivery','Entrega',delivered]];
  const guidance=delivered?`Trabajo entregado.${!job.internal_job&&outstanding?' El cliente todavía tiene saldo pendiente.':''}`:
    mustInspect?'Falta la inspección de ingreso. Puede ir preparando el presupuesto mientras tanto.':
    job.internal_job?(workComplete?'Trabajo terminado. Falta entregar el vehículo.':
      finished?'Trabajo terminado. Falta aprobar o rechazar el presupuesto interno.':
      'Registre cada gasto y marque el trabajo como terminado al acabar. Es mantenimiento interno: es costo del negocio y no se le cobra a nadie.'):
    !financial?'Puede trabajar en el diagnóstico; los importes requieren autorización.':
    approved&&!decided?`Sigue vigente la versión ${approved.revision}, ya aprobada. La última versión está ${latest?.status==='Rechazado'?'rechazada':'pendiente de decisión'}.`:
    latest?.status==='Rechazado'?'El cliente rechazó el presupuesto. Prepare una nueva versión.':
    !budgeted?'Falta el presupuesto: qué se le hará, cuánto cuesta y cuánto pagará el cliente.':
    !decided?'Falta que el cliente apruebe el presupuesto.':
    current==='work'?'Presupuesto aprobado. Registre cada gasto y marque el trabajo como terminado al acabar.':
    current==='collections'&&issued&&!settled?`Trabajo terminado. ${collectionEvidence}`:
    current==='delivery'?'Trabajo terminado y cobrado. Falta entregar el vehículo.':
    'Trabajo terminado. Falta emitir y cobrar lo acordado.';
  const description=!delivered&&!diagnosed&&!mustInspect?`${guidance} Sigue pendiente la inspección de ingreso.`:guidance;
  return{stages:definitions.map(([key,label,complete]):WorkshopStage=>({key,label,complete,current:key===current,
    ...(key==='collections'&&!job.internal_job?{evidence:collectionEvidence}:{})})),
    current,description,latest,approved};
}

export function workshopMoney(file:CaseFile,orderId:string){
  // A missing allocation on a shared expense must never expose its full header.
  return operationMoney({...file,expenses:(file.expenses??[]).map(expense=>expense.shared
    ?{...expense,scope_amount:expense.scope_amount??0}:expense)},orderId);
}

export interface WorkshopAdditionalCost {
  costId:string;description:string;amount:number;
  revision:number|null;state:'sin-revision'|'borrador'|'rechazado'|'aprobado';hint:string;
}

// A cost classified "Adicional autorizado" that no approved version carries stays
// outside the customer scope. It is surfaced with its amount and the exact missing
// step, and it is never added to the pending amount without an approved, issued scope.
export function workshopUnbudgetedAdditionals(file:CaseFile,orderId:string):WorkshopAdditionalCost[]{
  const quotes=(file.quotes??[]).filter(quote=>quote.order_id===orderId);
  const costs=(file.costs??[]).filter(cost=>cost.order_id===orderId);
  const {outside}=budgetAdditionalItems(
    quotes.map(quote=>({id:quote.id,revision:quote.revision,parent_id:quote.parent_id,status:quote.status,
      snapshot:{lines:quote.snapshot.lines.map(line=>({description:line.description,quantity:Number(line.quantity),
        unitPrice:Number(line.unitPrice),unitCost:line.unitCost===null?null:Number(line.unitCost)}))}})),
    costs.map(cost=>({id:cost.id,description:cost.description,amount:Number(cost.amount),
      disposition:cost.disposition,estimate_id:cost.estimate_id})));
  const sameAmount=(left:number,right:number)=>
    Math.abs(Math.round(left*100)/100-Math.round(right*100)/100)<0.005;
  return outside.map(cost=>{
    // The latest revision that already carries the same line tells the operator
    // which step is missing; the total never moves on its own.
    const match=quotes.filter(quote=>quote.snapshot.lines.some(line=>{
      if(line.description.trim().toLowerCase()!==cost.description.trim().toLowerCase())return false;
      const lineAmount=line.unitCost===null?0:Number(line.unitCost)*Number(line.quantity);
      return sameAmount(lineAmount,cost.amount);
    })).sort((a,b)=>b.revision-a.revision)[0];
    if(!match)return{costId:cost.costId,description:cost.description,amount:cost.amount,revision:null,state:'sin-revision' as const,
      hint:'No suma a lo pendiente de cobrar: falta agregarlo a una revisión, aprobarla y emitir el importe.'};
    if(match.status==='Aprobado')return{costId:cost.costId,description:cost.description,amount:cost.amount,
      revision:match.revision,state:'aprobado' as const,
      hint:`Está en la revisión ${match.revision} aprobada: falta emitir el importe para que aparezca en pendiente de cobrar.`};
    if(match.status==='Rechazado')return{costId:cost.costId,description:cost.description,amount:cost.amount,
      revision:match.revision,state:'rechazado' as const,
      hint:`La revisión ${match.revision} fue rechazada: falta una nueva revisión aprobada y la emisión del importe.`};
    return{costId:cost.costId,description:cost.description,amount:cost.amount,revision:match.revision,state:'borrador' as const,
      hint:`Está en la revisión ${match.revision}, todavía en borrador: falta la aprobación del cliente y la emisión del importe.`};
  });
}

// What to do in the stage that now applies, as an instruction and as the name of its button.
export const workshopNextStep:Record<WorkshopSection,{text:string;action:string}>={
  summary:{text:'Revise el trabajo.',action:'Ver resumen'},documents:{text:'Agregue fotos o comprobantes.',action:'Ver fotos'},
  diagnosis:{text:'Anote kilometraje, combustible y cómo llegó el vehículo.',action:'Hacer la inspección de ingreso'},
  budget:{text:'Detalle repuestos y mano de obra, con su costo y el precio para el cliente.',action:'Hacer el presupuesto'},
  approval:{text:'Registre si el cliente aprobó o rechazó el presupuesto.',action:'Registrar la decisión del cliente'},
  work:{text:'Registre cada gasto en su partida y avise cuando el trabajo esté terminado.',action:'Ir al trabajo y sus gastos'},
  collections:{text:'Emita lo acordado y registre lo que pague el cliente.',action:'Cobrar al cliente'},
  delivery:{text:'Revise lo pendiente y entregue el vehículo.',action:'Entregar el vehículo'},
};
