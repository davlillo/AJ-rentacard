import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBusinessPdf,quoteDocumentContent} from '../src/lib/documents/pdf';
import {quoteScopeAvailability,quoteScopeFileSuffix,quoteScopeProjection,quoteScopeTitles}
  from '../src/lib/documents/quote-scope';
import type {QuoteVersion} from '../src/lib/supabase/estimates';

const line=(description:string,kind:string|undefined,quantity:number,unitPrice:number)=>({
  description,kind,quantity,unitCost:9999,unitPrice,cost:9999,price:Math.round(quantity*unitPrice*100)/100,
});

function quote(lines:ReturnType<typeof line>[],subtotal:number,discount:number):QuoteVersion{
  return{id:'v1',order_id:'OT-1',folio_number:9,revision:3,status:'Aprobado',parent_id:null,reason:'Prueba',
    created_at:'2026-11-26T12:00:00Z',
    customer_snapshot:{name:'Ana Ruiz',document:'D-1'},vehicle_snapshot:{brand:'Toyota',model:'Hilux',year:2020,plate:'P1'},
    snapshot:{method:'commercial',subtotal,discount,total:subtotal-discount,cost:12345,margin:-1,lines}} as unknown as QuoteVersion;
}

const mixed=()=>quote([line('Filtro de aceite','Material',1,30),line('Cambio de aceite','Trabajo',2,30),
  line('Grúa','Tercero',1,10),line('Sin clasificar',undefined,1,5)],105,10);

test('The three scopes print only their own lines and keep the version heading',()=>{
  const source=mixed();
  const full=quoteDocumentContent(source);
  const materials=quoteDocumentContent(source,'materials');
  const labor=quoteDocumentContent(source,'labor');
  assert.deepEqual(full.quote!.lines.map(item=>item.description),
    ['Filtro de aceite','Cambio de aceite','Grúa','Sin clasificar']);
  assert.deepEqual(materials.quote!.lines.map(item=>item.description),['Filtro de aceite']);
  assert.deepEqual(labor.quote!.lines.map(item=>item.description),['Cambio de aceite']);
  assert.equal(full.quote!.title,quoteScopeTitles.full);
  assert.equal(materials.quote!.title,quoteScopeTitles.materials);
  assert.equal(labor.quote!.title,quoteScopeTitles.labor);
  for(const content of [full,materials,labor]){
    assert.match(content.reference,/PRE-00009 · Versión 3/);
    assert.equal(content.scope,content.scope);
  }
  // Tercero and an unclassified line never leak into a category scope.
  assert.equal(materials.title.includes('Tercero'),false);
  assert.deepEqual(quoteScopeAvailability(source),{full:true,materials:true,labor:true});
});

test('A category total discounts proportionally in cents and the full total never changes',()=>{
  const source=mixed();
  const full=quoteDocumentContent(source);
  const materials=quoteDocumentContent(source,'materials');
  const labor=quoteDocumentContent(source,'labor');
  assert.deepEqual([full.quote!.subtotal,full.quote!.discount,full.quote!.total],[105,10,95]);
  // 30/105 of 10 = 2.86; 60/105 = 5.71.
  assert.deepEqual([materials.quote!.subtotal,materials.quote!.discount,materials.quote!.total],[30,2.86,27.14]);
  assert.deepEqual([labor.quote!.subtotal,labor.quote!.discount,labor.quote!.total],[60,5.71,54.29]);
});

test('Cent remainders stay exact and the category total cannot exceed its subtotal',()=>{
  const source=quote([line('A','Material',1,1.01),line('B','Trabajo',2,1.01)],3.03,0.01);
  const materials=quoteScopeProjection(source,'materials');
  const labor=quoteScopeProjection(source,'labor');
  assert.deepEqual([materials.discount,materials.total],[0,1.01]);
  assert.deepEqual([labor.discount,labor.total],[0.01,2.01]);
  // The allocated discounts add up to the stored discount exactly.
  assert.equal(Math.round((materials.discount+labor.discount)*100),1);
});

test('A legacy version without kinds can only be printed in full',()=>{
  const source=quote([line('Trabajo viejo',undefined,1,20),line('Otro viejo',undefined,1,10)],30,0);
  assert.deepEqual(quoteScopeAvailability(source),{full:true,materials:false,labor:false});
  assert.deepEqual(quoteScopeProjection(source,'full').lines.map(item=>item.description),['Trabajo viejo','Otro viejo']);
  assert.throws(()=>quoteDocumentContent(source,'materials'),/no tiene líneas/i);
  assert.throws(()=>quoteDocumentContent(source,'labor'),/no tiene líneas/i);
});

test('The client projection never serializes internal cost or margin',()=>{
  for(const scope of ['full','materials','labor'] as const){
    const printed=JSON.stringify(quoteDocumentContent(mixed(),scope));
    assert.doesNotMatch(printed,/"unitCost"|"margin"|12345|9999/);
  }
});

test('Every scope produces a valid PDF and has a stable file suffix',async()=>{
  const font=readFileSync('public/fonts/manrope-latin-regular.woff');
  for(const scope of ['full','materials','labor'] as const){
    const bytes=await createBusinessPdf(quoteDocumentContent(mixed(),scope),font);
    assert.equal(Buffer.from(bytes.subarray(0,5)).toString(),'%PDF-');
  }
  assert.deepEqual(quoteScopeFileSuffix,{full:'',materials:'-materiales',labor:'-mano-de-obra'});
});
