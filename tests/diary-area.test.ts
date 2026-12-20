import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diaryAreas} from '../src/controladores/diary-area';
import {moneyOfPeriod} from '../supabase/functions/assistant/money-tools';

const link=(orderId:string|null,reservationId:string|null,amount=1)=>({kind:'Abono aplicado',amount,orderId,reservationId});
test('a collection belongs to the part of the business that earned it',()=>{
  const receipt=(links:ReturnType<typeof link>[])=>diaryAreas({area:'Por aplicación',source_type:'receipt',links} as never);
  assert.deepEqual(receipt([link('OT-1',null),link('OT-2',null)]),['Taller']);
  assert.deepEqual(receipt([link('OT-1',null),link(null,'r1')]),['Taller','Alquileres']);
  assert.deepEqual(receipt([]),['Anticipo sin asociar']);
  assert.deepEqual(diaryAreas({area:'Renta',source_type:'expense',links:[]}),['Alquileres']);
});
test('the assistant splits a receipt between areas by its links, without losing a cent',()=>{
  const rows=[{inflow:100.1,outflow:0,area:'Por aplicación',source_type:'receipt',links:[link('OT-1',null,60.05),link(null,'r1',20)]},{inflow:0,outflow:30,area:'Renta',source_type:'expense',links:[]}];
  const areas=moneyOfPeriod({rows},'a','b').por_area as {nombre:string;entro:number;salio:number}[];
  assert.deepEqual(areas.map(area=>[area.nombre,area.entro,area.salio]),[['Taller',60.05,0],['Alquileres',20,30],['Anticipo sin asociar',20.05,0]]);
});
