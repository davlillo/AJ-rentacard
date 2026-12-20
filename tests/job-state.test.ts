import assert from 'node:assert/strict';
import test from 'node:test';
import {jobState,jobStates,jobStateTone} from '../src/controladores/job-state';

test('The state of a job says where it really is, not the internal status code',()=>{
  assert.equal(jobState({status:'Presupuesto'}),'Presupuesto');
  assert.equal(jobState({status:'Diagnóstico'}),'En diagnóstico');
  assert.equal(jobState({status:'Diagnóstico',active_estimate_id:'approved'}),'En trabajo');
  assert.equal(jobState({status:'En proceso'}),'En trabajo');
  assert.equal(jobState({status:'Control de calidad',active_estimate_id:'approved'}),'Listo para entregar');
  assert.equal(jobState({status:'Entregado',active_estimate_id:'approved'}),'Entregado');
});
test('A budget approved before the vehicle arrives is still a budget, and unknown codes stay visible',()=>{
  assert.equal(jobState({status:'Presupuesto',active_estimate_id:'approved'}),'Presupuesto');
  assert.equal(jobState({status:'Otro'}),'Otro');
});
test('Every state has a tone and they follow the order of the work',()=>{
  assert.deepEqual([...jobStates],['Presupuesto','En diagnóstico','En trabajo','Listo para entregar','Entregado']);
  assert.deepEqual(jobStates.map(jobStateTone),['gray','amber','blue','green','gray']);
});
