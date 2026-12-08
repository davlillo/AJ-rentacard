import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientExtraQuotePayload,clientExtraStateLabels,isParentVersionConflict,parentConflictRecovery,workshopClientExtras}
  from '../src/controladores/workshop-extras';
import type {CaseFile} from '../src/lib/supabase/cases';

const baseLine={description:'Trabajo inicial',quantity:1,unitCost:40,unitPrice:100,cost:40,price:100,kind:'Trabajo'};

function extraLine(clientPrice:number,internal=10){
  return{description:'Repuesto extra',quantity:1,unitCost:internal,unitPrice:clientPrice,cost:internal,price:clientPrice,kind:'Material'};
}

function snapshot(lines:unknown[],discount=0,total=100){
  return{method:'commercial',subtotal:lines.reduce((sum:number,line)=>sum+(line as {price:number}).price,0),
    discount,total:total-discount,cost:50,margin:total-discount-50,lines};
}

function file(versions:unknown[],extra:{status?:string;active?:string;documents?:unknown[]}={}):CaseFile{
  return{financialAccess:true,
    orders:[{id:'OT-10',status:'En proceso',internal_job:false,active_estimate_id:extra.active??'v1'}],
    quotes:versions,
    costs:[{id:'C-10',order_id:'OT-10',description:'Repuesto extra',quantity:1,unit_cost:10,amount:10,
      disposition:'Adicional autorizado',estimate_id:null,kind:'Compra directa',supplier:'Proveedor',
      source_reference:'',expense_id:null,version:1,reason:'Hallazgo',occurred_at:'2026-11-20',
      created_by:'user',created_at:'2026-11-20'}],
    expenses:[],documents:(extra.documents??[]) as CaseFile['documents'],applications:[],advances:[],inspections:[],
  } as unknown as CaseFile;
}

const v1={id:'v1',order_id:'OT-10',revision:1,parent_id:null,status:'Aprobado',reason:'Inicial',
  snapshot:snapshot([baseLine],0,100)};
const v2Draft={id:'v2',order_id:'OT-10',revision:2,parent_id:'v1',status:'Borrador',reason:'Extra',
  snapshot:snapshot([baseLine,extraLine(25)],0,125)};
const v2Approved={...v2Draft,status:'Aprobado'};

test('recognizes only the parent version conflict message or code',()=>{
  assert.equal(isParentVersionConflict('Existe una versión más reciente. Actualice el pliego.'),true);
  assert.equal(isParentVersionConflict('PARENT_VERSION_CONFLICT'),true);
  assert.equal(isParentVersionConflict('El registro cambió. Actualice antes de guardar.'),false);
});

test('refresh after a conflict changes the parent in the next user attempt',async()=>{
  const v2={...v1,id:'v2',revision:2,parent_id:'v1'};
  let current=file([v1]);let refreshes=0;
  const payload=()=>clientExtraQuotePayload(current,'OT-10',{costId:'C-10',clientUnitPrice:'25'});
  const first=payload();
  const error='Existe una versión más reciente. Actualice el pliego.';
  if(parentConflictRecovery(error,false)==='automatic'){refreshes++;current=file([v1,v2]);}
  const second=payload();
  assert.equal(refreshes,1);
  assert.equal(first.parentId,'v1');
  assert.equal(second.parentId,'v2');
  assert.notDeepEqual(first,second);
  assert.equal(parentConflictRecovery(error,true),'manual');
  assert.equal(parentConflictRecovery('Otro error',false),'none');
});

test('after refreshing an already created extra, the next payload is rejected',()=>{
  assert.throws(()=>clientExtraQuotePayload(file([v1,v2Draft]),'OT-10',
    {costId:'C-10',clientUnitPrice:'25'}),/ya tiene precio al cliente en la revisión 2/i);
});

test('The supplier cost enters as "sin precio" and never becomes collectible by itself',()=>{
  const [extra]=workshopClientExtras(file([v1]),'OT-10');
  assert.equal(extra.internalCost,10);
  assert.equal(extra.clientPrice,null);
  assert.equal(extra.state,'sin-precio');
  assert.match(extra.hint,/costo interno no se cobra solo/i);
  assert.equal(clientExtraStateLabels['sin-precio'],'Falta indicar el precio al cliente');
});

test('The new full-scope revision keeps every old line and adds exactly one priced line',()=>{
  const payload=clientExtraQuotePayload(file([v1]),'OT-10',{costId:'C-10',clientUnitPrice:'25'});
  const lines=payload.lines as {description:string;unitPrice:number;unitCost:number;kind:string}[];
  assert.equal(lines.length,2);
  assert.deepEqual(lines[0],{description:'Trabajo inicial',quantity:1,unitPrice:100,unitCost:40,kind:'Trabajo'});
  assert.deepEqual(lines[1],{description:'Repuesto extra',quantity:1,unitPrice:25,unitCost:10,kind:'Material'});
  // The internal cost and the client price stay separate fields.
  assert.equal(lines[1].unitCost,10);
  assert.equal(lines[1].unitPrice,25);
  assert.match(String(payload.reason),/Adicional al cliente/);
  assert.equal(payload.discount,0);
});

test('Each state names the exact missing step: approval, rejection, issuance',()=>{
  const pending=workshopClientExtras(file([v1,v2Draft]),'OT-10')[0];
  assert.deepEqual([pending.state,pending.clientPrice,pending.revision],['pendiente-aprobacion',25,2]);
  assert.match(pending.hint,/falta registrar la aprobación/i);

  const rejected={...v2Draft,status:'Rechazado'};
  const rejectedExtra=workshopClientExtras(file([v1,rejected]),'OT-10')[0];
  assert.equal(rejectedExtra.state,'rechazado');

  const approved=workshopClientExtras(file([v1,v2Approved],{active:'v2'}),'OT-10')[0];
  assert.equal(approved.state,'aprobado');
  assert.match(approved.hint,/falta emitir el importe/i);

  const emitted=workshopClientExtras(file([v1,v2Approved],{active:'v2',
    documents:[{amount:125,scope_amount:125,scope_balance:125}]}),'OT-10')[0];
  assert.equal(emitted.state,'emitido');
});

test('The same cost cannot be added twice while its revision is pending or approved',()=>{
  for(const version of [v2Draft,v2Approved]){
    assert.throws(()=>clientExtraQuotePayload(file([v1,version]),'OT-10',{costId:'C-10',clientUnitPrice:'30'}),
      /ya tiene precio al cliente/i);
  }
});

test('A rejected revision is re-priced by replacing its line, never by duplicating it',()=>{
  const rejected={...v2Draft,status:'Rechazado'};
  const payload=clientExtraQuotePayload(file([v1,rejected]),'OT-10',{costId:'C-10',clientUnitPrice:'30'});
  const lines=payload.lines as {description:string;unitPrice:number}[];
  assert.deepEqual(lines.map(line=>line.description),['Trabajo inicial','Repuesto extra']);
  assert.equal(lines[1].unitPrice,30);
});

test('Only an authorized additional is offered and the price must be positive with cents',()=>{  const source=file([v1]);
  assert.throws(()=>clientExtraQuotePayload(source,'OT-10',{costId:'C-10',clientUnitPrice:'0'}),/mayor que cero/i);
  assert.throws(()=>clientExtraQuotePayload(source,'OT-10',{costId:'C-10',clientUnitPrice:'10.999'}),/dos decimales/i);
  assert.throws(()=>clientExtraQuotePayload(source,'OT-20',{costId:'C-10',clientUnitPrice:'10'}),/no se encontró/i);
  const included=file([v1]);
  included.costs=[{...included.costs![0],disposition:'Incluido'}];
  assert.throws(()=>clientExtraQuotePayload(included,'OT-10',{costId:'C-10',clientUnitPrice:'10'}),
    /Adicional autorizado/);
});

test('A version whose lines do not sum to its subtotal is never silently repriced',()=>{
  const margin={...v1,snapshot:{...v1.snapshot,subtotal:120,total:120}};
  assert.throws(()=>clientExtraQuotePayload(file([margin]),'OT-10',{costId:'C-10',clientUnitPrice:'25'}),
    /no se puede copiar sin cambiar el importe/i);
  const inflated={...v1,snapshot:{...v1.snapshot,subtotal:80,total:80}};
  const payload=clientExtraQuotePayload(file([inflated]),'OT-10',{costId:'C-10',clientUnitPrice:'25'});
  // 100 (copied) - 80 (agreed base) = 20 discount; total stays 80 + 25.
  assert.equal(payload.discount,20);
});

test('an authorized cost without a priced revision remains outside the issued scope',()=>{
  const source=file([v1],{documents:[{amount:100,scope_amount:100,scope_balance:0}]});
  const extra=workshopClientExtras(source,'OT-10')[0];
  assert.equal(extra.state,'sin-precio');
  assert.equal(extra.clientPrice,null);
  assert.match(extra.hint,/crear una revisión.*apruébela.*emita/i);
  assert.equal(source.quotes![0].snapshot.total,100);
});
