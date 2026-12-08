import type {WorkshopCost} from '@/lib/supabase/workshop';
import type {CostAllocation} from '@/lib/supabase/cases';

export interface CostDraftLine {description:string;kind:string;quantity:string;unitPrice:string;unitCost:string;sourceCostId?:string;sourceCostVersion?:number;}

export function costsForOrder(costs:WorkshopCost[],orderId:string):WorkshopCost[]{
  return costs.filter(cost=>cost.order_id===orderId);
}

export function incorporateCost(lines:CostDraftLine[],cost:WorkshopCost,allocations:CostAllocation[]):CostDraftLine[]{
  if(allocations.some(allocation=>allocation.cost_id===cost.id)||lines.some(line=>line.sourceCostId===cost.id))return lines;
  const added:CostDraftLine={description:cost.description,kind:'Indirecto',quantity:String(cost.quantity),unitPrice:'',unitCost:String(cost.unit_cost),sourceCostId:cost.id,sourceCostVersion:cost.version};
  return lines.length===1&&!lines[0].description&&!lines[0].unitPrice?[added]:[...lines,added];
}
