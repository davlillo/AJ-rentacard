import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {costsForOrder,incorporateCost} from '../src/controladores/budget-cost-origins';
import type {WorkshopCost} from '../src/lib/supabase/workshop';

const cost={id:'cost-1',order_id:'order-1',description:'Repuesto',quantity:2,unit_cost:5,version:3} as WorkshopCost;
const other={...cost,id:'cost-2',order_id:'order-2'};
const empty={description:'',kind:'Material',quantity:'1',unitPrice:'',unitCost:''};
const read=(path:string)=>readFileSync(path,'utf8');

test('el editor recibe el folio y expone solo los costos de su trabajo',()=>{
  assert.deepEqual(costsForOrder([cost,other],'order-1'),[cost]);
  assert.match(read('src/components/templates/workshop-case-screen.tsx'),/<BudgetEditor[^>]*caseFile=\{file\}/);
  assert.match(read('src/components/organisms/budget-cost-origins.tsx'),/costsForOrder\(file\.costs\?\?\[\],orderId\)/);
});

test('incorporar conserva origen y versión y evita costos repetidos o vinculados',()=>{
  const lines=incorporateCost([empty],cost,[]);
  assert.deepEqual(lines,[{description:'Repuesto',kind:'Indirecto',quantity:'2',unitPrice:'',unitCost:'5',sourceCostId:'cost-1',sourceCostVersion:3}]);
  assert.equal(incorporateCost(lines,cost,[]),lines);
  const original=[empty];
  assert.equal(incorporateCost(original,cost,[{cost_id:cost.id} as never]),original);
  assert.deepEqual([empty],[{description:'',kind:'Material',quantity:'1',unitPrice:'',unitCost:''}]);
});

test('el guardado usa revisión padre y la ruta SQL inserta una versión sin crear movimientos',()=>{
  const editor=read('src/components/templates/operational-estimates.tsx');
  const screen=read('src/components/templates/workshop-case-screen.tsx');
  const connected=read('supabase/migrations/20261102000100_connected_money.sql').split('create function public.record_connected_quote')[1].split('end $$;')[0];
  const save=read('supabase/migrations/20261031000100_usable_quote_workspace.sql').split('create function public.save_workshop_quote')[1].split('end $$;')[0];
  const sql=read('supabase/migrations/20261030000100_vehicle_case_files.sql').split("elsif command='quote' then")[1].split("elsif command=")[0];
  assert.match(screen,/parentId:latest\?\.id\?\?null/);
  assert.match(editor,/parentId:revisionParent/);
  assert.match(editor,/recordConnectedQuote\(payload,key\)/);
  assert.match(connected,/public\.save_workshop_quote\(payload/);
  assert.match(save,/execute_case_command\('quote'/);
  assert.match(sql,/parent\.id is distinct from \(payload->>'parentId'\)::uuid/);
  assert.match(sql,/insert into public\.estimate_versions/i);
  assert.match(sql,/coalesce\(parent\.revision,0\)\+1/);
  assert.doesNotMatch(sql,/update public\.estimate_versions/i);
  assert.doesNotMatch(connected,/record_linked_expense|record_linked_receipt|execute_billing_command|insert into public\.(expenses|customer_payments)/i);
});
