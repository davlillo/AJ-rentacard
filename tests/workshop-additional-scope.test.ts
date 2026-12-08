import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workshopCollections} from '../src/controladores/workshop-collections';
import {workshopUnbudgetedAdditionals} from '../src/controladores/workshop-pipeline';
import type {CaseFile} from '../src/lib/supabase/cases';

// The reported case: a $100 budget, a $10 cost classified "Adicional autorizado"
// and a pending receivable that does not move until the additional is inside an
// approved revision with its issued amount. This is the local reproduction.
const baseLine=(description:string,unitCost:number|null,unitPrice:number)=>({description,quantity:1,unitPrice,unitCost});

function fixture(active:'v1'|'v2'):CaseFile{
  const versions:NonNullable<CaseFile['quotes']>=[
    {id:'v1',order_id:'OT-10',revision:1,parent_id:null,status:'Aprobado',folio_number:10,
      snapshot:{total:100,cost:40,lines:[baseLine('Trabajo inicial',40,100)]}}] as unknown as NonNullable<CaseFile['quotes']>;
  if(active==='v2'){
    const v2={id:'v2',order_id:'OT-10',revision:2,parent_id:'v1',status:'Aprobado',
      folio_number:10,snapshot:{total:110,cost:50,lines:[baseLine('Trabajo inicial',40,100),baseLine('Repuesto extra',10,10)]}} as unknown as NonNullable<CaseFile['quotes']>[number];
    versions.push(v2);
  }
  return{
    financialAccess:true,
    orders:[{id:'OT-10',active_estimate_id:active,status:'En proceso',internal_job:false}],
    quotes:versions,
    costs:[{id:'C-10',order_id:'OT-10',description:'Repuesto extra',amount:10,disposition:'Adicional autorizado',
      estimate_id:null,kind:'Material',quantity:1,unit_cost:10,supplier:'Proveedor',source_reference:'',
      expense_id:null,version:1,reason:'Hallazgo en el trabajo',occurred_at:'2026-11-20',created_by:'user',created_at:'2026-11-20'}],
    expenses:[],documents:[],applications:[],advances:[],inspections:[],
  } as unknown as CaseFile;
}

test('The $10 authorized additional stays outside the pending receivable until the approved revision carries it',()=>{
  // Before: only the $100 revision is active and issued.
  const before=fixture('v1');
  before.documents=[{id:'D-100',description:'Cobro',amount:100,scope_amount:100,scope_balance:100,
    issued_on:'2026-11-20',due_on:'2026-12-20',folio_number:1}] as unknown as CaseFile['documents'];
  const summary=workshopCollections(before,'OT-10');
  assert.equal(summary.agreed,100);
  assert.equal(summary.balance,100);
  const outside=workshopUnbudgetedAdditionals(before,'OT-10');
  assert.deepEqual(outside.map(item=>[item.description,item.amount,item.state]),[['Repuesto extra',10,'sin-revision']]);
  assert.match(outside[0].hint,/No suma a lo pendiente de cobrar/);
  // The money that the client owes does not include the additional yet.
  assert.equal(summary.balance,100);

  // After: the revision that carries the line is approved and its $110 amount is issued.
  const after=fixture('v2');
  after.documents=[{id:'D-110',description:'Cobro',amount:110,scope_amount:110,scope_balance:110,
    issued_on:'2026-11-20',due_on:'2026-12-20',folio_number:2}] as unknown as CaseFile['documents'];
  const updated=workshopCollections(after,'OT-10');
  assert.equal(updated.agreed,110);
  assert.equal(updated.balance,110);
  assert.equal(workshopUnbudgetedAdditionals(after,'OT-10').length,0);
});
