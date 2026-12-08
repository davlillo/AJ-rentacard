import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {exportCobros} from '../src/lib/exports/cobros';
import {exportDiario} from '../src/lib/exports/diario';
import {exportPresupuestos} from '../src/lib/exports/presupuestos';
import type {Receivable,CustomerPayment,PaymentApplication} from '../src/lib/supabase/billing';
import type {DiaryRow} from '../src/lib/supabase/diary';
import type {QuoteVersion} from '../src/lib/supabase/estimates';
const date='2026-12-06';
function roundtrip(workbook:XLSX.WorkBook){return XLSX.read(XLSX.write(workbook,{type:'buffer',bookType:'xlsx'}),{type:'buffer',cellDates:true});}
test('cobros produce documentos, aplicaciones y saldos numéricos',()=>{
 const document={id:'d',customer_id:'c',current_customer_id:'c',customer_snapshot:{name:'Ana'},amount:100,balance:60,issued_on:date,due_on:date,description:'Trabajo'} as Receivable;
 const payment={id:'p',folio_number:7,amount:40,paid_on:date} as CustomerPayment;
 const application={payment_id:'p',document_id:'d',effective_on:date,amount:40,kind:'Pago',reason:''} as PaymentApplication;
 const result=exportCobros({documents:[document],payments:[payment],applications:[application]},date);const wb=roundtrip(result.workbook);
 assert.equal(result.filename,'cobros-2026-12-06.xlsx');assert.deepEqual(wb.SheetNames,['Resumen','Documentos','Pagos','Aplicaciones','Saldo por cliente']);
 assert.equal(wb.Sheets.Documentos.F2.v,100);assert.equal(wb.Sheets.Documentos.C2.t,'d');assert.equal(wb.Sheets.Aplicaciones.E2.v,40);assert.equal(wb.Sheets['Saldo por cliente'].B2.v,60);
});
test('diario exporta exactamente las filas recibidas',()=>{const result=exportDiario([{date,kind:'Egreso',area:'Taller',account:'Caja',concept:'Repuesto',amount:12,inflow:0,outflow:12} as DiaryRow],date);const wb=roundtrip(result.workbook);assert.equal(result.filename,'libro-diario-2026-12-06.xlsx');assert.deepEqual(wb.SheetNames,['Movimientos']);assert.equal(wb.Sheets.Movimientos.A2.t,'d');assert.equal(wb.Sheets.Movimientos.F2.v,12);});
test('presupuestos conserva versiones, líneas y costos ausentes',()=>{const quote={id:'q',order_id:'o',revision:2,status:'Aprobado',created_at:date,customer_snapshot:{name:'Ana'},snapshot:{cost:5,costComplete:false,total:20,margin:null,lines:[{description:'Parte',kind:'Material',quantity:1,unitCost:null,cost:null,unitPrice:20,price:20}]}} as QuoteVersion;const result=exportPresupuestos([quote],date);const wb=roundtrip(result.workbook);assert.equal(result.filename,'presupuestos-2026-12-06.xlsx');assert.deepEqual(wb.SheetNames,['Versiones','Líneas']);assert.equal(wb.Sheets.Versiones.H2.v,20);assert.equal(wb.Sheets.Versiones.G2,undefined);assert.equal(wb.Sheets['Líneas'].J2.v,20);assert.equal(wb.Sheets['Líneas'].K2,undefined);});
