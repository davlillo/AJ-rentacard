import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applicationLabel,dueLabel,documentConcept,shortDay} from '../src/controladores/document-concept';

test('the stored concept is told in the words of the business',()=>{
  assert.equal(documentConcept('Alcance aprobado OT-1 V2'),'Presupuesto aprobado del trabajo OT-00001');
  assert.equal(documentConcept('Alquiler 2026-12-19 al 2026-12-21 · P100-000'),'Alquiler del 19 dic 2026 al 21 dic 2026 · P100-000');
  assert.equal(documentConcept('Lavado de motor'),'Lavado de motor');
});
test('the due date says what it means today',()=>{
  assert.equal(dueLabel({balance:0,days_overdue:9}),'Pagado');
  assert.equal(dueLabel({balance:5,days_overdue:0}),'Por vencer');
  assert.equal(dueLabel({balance:5,days_overdue:1}),'Venció hace 1 día');
  assert.equal(dueLabel({balance:5,days_overdue:12}),'Venció hace 12 días');
});
test('days and movements have one wording',()=>{
  assert.equal(shortDay('2026-12-19'),'19 dic 2026');
  assert.equal(shortDay(null),'');
  assert.equal(shortDay('sin fecha'),'sin fecha');
  assert.equal(applicationLabel('Aplicacion'),'Cobro usado');
  assert.equal(applicationLabel('Reverso'),'Cobro retirado');
});
