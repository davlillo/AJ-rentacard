import type {WorkshopCost} from '@/lib/supabase/workshop';
import type {CostAllocation} from '@/lib/supabase/cases';

export type CostDivision='budget'|'additional'|'additional-approved';
export interface CostDivisionInfo{division:CostDivision;label:string;hint:string;}

export function costDivision(cost:WorkshopCost,allocations?:CostAllocation[]):CostDivisionInfo{
  if(cost.estimate_id||allocations?.some(allocation=>allocation.cost_id===cost.id&&allocation.estimate_id))
    return {division:'budget',label:'Del presupuesto',hint:'Este costo está ligado a un presupuesto.'};
  if(cost.disposition==='Adicional autorizado')
    return {division:'additional-approved',label:'Adicional aprobado',hint:'Este costo adicional ya fue autorizado para cobro.'};
  return {division:'additional',label:'Adicional',hint:'Falta definir cómo se cobrará este costo.'};
}
