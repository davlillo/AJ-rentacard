import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {quoteKindGroups} from '../src/lib/documents/quote-groups';
import {createBusinessPdf,quoteDocumentContent} from '../src/lib/documents/pdf';
import type {QuoteVersion} from '../src/lib/supabase/estimates';

const line=(kind:string|undefined,amount:number,description=`${kind??'Sin tipo'} ${amount}`)=>
  ({description,quantity:1,unitPrice:amount,amount,kind});

test('Parts and labor group apart in the order the operator sees, without losing money',()=>{
  const {groups,split}=quoteKindGroups([line('Trabajo',40),line('Material',25.5),line('Trabajo',10),line('Material',4.5)]);
  assert.equal(split,true);
  assert.deepEqual(groups.map(group=>group.label),['Repuestos y materiales','Mano de obra']);
  assert.deepEqual(groups.map(group=>group.subtotal),[30,50]);
  assert.deepEqual(groups.map(group=>group.lines.length),[2,2]);
  assert.equal(groups.reduce((sum,group)=>sum+group.subtotal,0),80);
});

test('Every kind keeps its own block and an unknown kind falls into other costs',()=>{
  const {groups}=quoteKindGroups([line('Material',10),line('Trabajo',20),line('Tercero',30),line('Indirecto',40),line('Raro',5)]);
  assert.deepEqual(groups.map(group=>group.key),['Material','Trabajo','Tercero','Indirecto']);
  assert.deepEqual(groups.map(group=>group.subtotal),[10,20,30,45]);
});

test('A legacy version without a recognized kind keeps the single detail table',()=>{
  const {groups,split}=quoteKindGroups([line(undefined,12),line(undefined,8)]);
  assert.equal(split,false);
  assert.equal(groups.length,1);assert.equal(groups[0].label,'Detalle del servicio');
  assert.equal(groups[0].subtotal,20);
});

test('The client projection carries the kind but never the internal cost',async()=>{
  const quote={id:'v1',order_id:'OT-1',folio_number:9,revision:2,status:'Aprobado',created_at:'2026-11-26T12:00:00Z',
    customer_snapshot:{name:'Ana Ruiz',document:'D-1'},vehicle_snapshot:{brand:'Toyota',model:'Hilux',year:2020,plate:'P1'},
    snapshot:{method:'commercial',subtotal:80,discount:0,total:80,cost:12345,margin:-1,lines:[
      {description:'Filtro de aceite',kind:'Material',quantity:1,unitCost:9999,unitPrice:30,cost:9999,price:30},
      {description:'Cambio de aceite',kind:'Trabajo',quantity:1,unitCost:9999,unitPrice:50,cost:9999,price:50},
    ]}} as unknown as QuoteVersion;
  const content=quoteDocumentContent(quote);
  assert.deepEqual(content.quote!.lines.map(item=>item.kind),['Material','Trabajo']);
  const printed=JSON.stringify(content);
  assert.ok(!printed.includes('12345'));assert.ok(!printed.includes('9999'));
  // Generating the document exercises the group labels against the embedded font.
  const bytes=await createBusinessPdf(content,readFileSync('public/fonts/manrope-latin-regular.woff'));
  assert.equal(Buffer.from(bytes.subarray(0,5)).toString(),'%PDF-');
});
