import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {costDivision} from '../src/controladores/workshop-cost-classification';
import type {WorkshopCost} from '../src/lib/supabase/workshop';
import type {CostAllocation} from '../src/lib/supabase/cases';

const cost=(values:Partial<WorkshopCost>={}):WorkshopCost=>({id:'cost-1',estimate_id:null,disposition:'Pendiente',...values} as WorkshopCost);
const allocation=(values:Partial<CostAllocation>={}):CostAllocation=>({cost_id:'cost-1',estimate_id:'estimate-1',...values} as CostAllocation);

test('a direct budget link takes precedence over approved additional',()=>{
  const result=costDivision(cost({estimate_id:'estimate-1',disposition:'Adicional autorizado'}));
  assert.equal(result.division,'budget'); assert.equal(result.label,'Del presupuesto'); assert.ok(result.hint);
});
test('a matching allocation links the cost to a budget',()=>{
  assert.equal(costDivision(cost(),[allocation()]).division,'budget');
  assert.equal(costDivision(cost(),[allocation({cost_id:'other'})]).division,'additional');
  assert.equal(costDivision(cost(),[allocation({estimate_id:null})]).division,'additional');
});
test('an unlinked authorized additional is approved',()=>{
  const result=costDivision(cost({disposition:'Adicional autorizado'}),[]);
  assert.equal(result.division,'additional-approved'); assert.equal(result.label,'Adicional aprobado'); assert.ok(result.hint);
});
test('other unlinked costs are additional',()=>{
  for(const disposition of ['Pendiente','Incluido','Interno','Absorbido','']){
    const result=costDivision(cost({disposition}));
    assert.equal(result.division,'additional'); assert.equal(result.label,'Adicional'); assert.ok(result.hint);
  }
});
