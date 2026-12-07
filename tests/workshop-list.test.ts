import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workshopListCounts,workshopListFilter,workshopListFilters,workshopListOrders}
  from '../src/controladores/workshop-list';

const order=(id:string,status:string,occurredAt:string)=>({id,status,occurredAt});

test('Delivered history is part of the source and gets its own tab',()=>{
  const orders=[order('OT-1','Entregado','2026-11-01'),order('OT-2','En proceso','2026-11-03'),
    order('OT-3','Control de calidad','2026-11-02'),order('OT-4','Presupuesto','2026-11-04')];
  assert.deepEqual(workshopListOrders(orders,'delivered').map(row=>row.id),['OT-1']);
  assert.deepEqual(workshopListOrders(orders,'ready').map(row=>row.id),['OT-3']);
  assert.deepEqual(workshopListOrders(orders,'active').map(row=>row.id),['OT-4','OT-2']);
  assert.deepEqual(workshopListOrders(orders,'all').map(row=>row.id),['OT-4','OT-2','OT-3','OT-1']);
  assert.deepEqual(workshopListCounts(orders),{active:2,ready:1,delivered:1,all:4});
  assert.deepEqual(workshopListFilters.map(filter=>filter.label),
    ['Activos','Listos para entregar','Entregados','Todos']);
});

test('No status is dropped or invented by the grouping',()=>{
  for(const status of ['Presupuesto','Diagnóstico','En proceso','Control de calidad','Entregado']){
    const filter=workshopListFilter(status);
    assert.equal(['active','ready','delivered'].includes(filter),true);
  }
  assert.equal(workshopListFilter('Diagnóstico'),'active');
  assert.equal(workshopListFilter('Entregado'),'delivered');
  assert.equal(workshopListFilter('Control de calidad'),'ready');
});

test('Newest first uses the persisted dates and survives legacy snake_case rows',()=>{
  const orders=[{id:'OT-9',status:'En proceso',occurred_at:'2026-11-05'},{id:'OT-10',status:'En proceso',createdAt:'2026-11-06'}];
  assert.deepEqual(workshopListOrders(orders,'all').map(row=>row.id),['OT-10','OT-9']);
});

test('The shared loader has no hidden status filter on work orders',()=>{
  const source=readFileSync('src/lib/supabase/business.ts','utf8');
  const block=source.slice(source.indexOf("readRows<WorkOrder>('work_orders'"),source.indexOf("readRows<Expense>"));
  assert.match(block,/'work_orders'/);
  assert.doesNotMatch(block,/\.eq\(['"]status|\.neq\(['"]status|\.in\(['"]status/);
});
