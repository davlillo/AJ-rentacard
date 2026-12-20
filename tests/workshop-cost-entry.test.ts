import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {amountCents,supplierCredit} from '../src/controladores/workshop-cost-entry';
import type {CaseExpense} from '../src/lib/supabase/cases';
import type {WorkshopCost} from '../src/lib/supabase/workshop';

test('Amounts are exact in cents',()=>{
  assert.equal(amountCents('0.30'),30);assert.equal(amountCents(19.99),1999);assert.equal(amountCents('1.001'),null);assert.equal(amountCents('abc'),null);
});

test('The supplier credit of a job is a separate fact, never the customer receivable',()=>{
  const costs=[{id:'c1',order_id:'OT-1',kind:'Compra directa',description:'Pastilla',supplier:'Proveedor',amount:100},
    {id:'c2',order_id:'OT-2',kind:'Compra directa',description:'Otro',supplier:'Otro',amount:500}] as unknown as WorkshopCost[];
  const expenses=[{id:'e1',direct_purchase_cost_id:'c1',amount:40}] as unknown as CaseExpense[];
  const credit=supplierCredit(costs,expenses,'OT-1');
  assert.equal(credit.known,true);
  assert.equal(credit.pending,6000);
  assert.equal(credit.lines.length,1);
  assert.equal(credit.lines[0].pending,6000);
  assert.equal(credit.lines[0].paid,4000);
  assert.equal(supplierCredit(costs,expenses,'OT-2').pending,50000);
  assert.equal(supplierCredit(undefined,expenses,'OT-1').known,false);
});

test('The collections section keeps the customer receivable first and states the supplier credit apart',()=>{
  const source=readFileSync(new URL('../src/components/organisms/workshop-collections.tsx',import.meta.url),'utf8');
  const receivable=source.indexOf('aria-label="Resumen de cobros"');
  const supplier=source.indexOf('aria-label={workshopMoneyLabels.costsHeading}');
  assert.ok(receivable>0&&supplier>receivable,'the supplier credit comes after the customer receivable');
  assert.match(source,/supplierCredit/);
  assert.match(source,/workshopMoneyLabels.costsHeading/);
  // The supplier credit lives in its own labelled block, not in the customer summary.
  const summary=source.slice(source.indexOf('aria-label="Resumen de cobros"'),source.indexOf('</dl>'));
  assert.equal(summary.includes('pendingWithSupplier'),false);
});
