import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocationSummary,costFinancialAccess} from '../src/controladores/workshop-cost-workspace';

test('Cost breakdown uses this job share, exact cents, and explicit empty retirement',()=>{
  assert.deepEqual(allocationSummary(500,[{amount:'420'},{amount:'80'}]),{total:50000,allocated:50000,remainder:0,valid:true});
  assert.equal(allocationSummary(500,[{amount:'420'},{amount:'100'}]).remainder,-2000);
  assert.equal(allocationSummary(500,[{amount:'420'},{amount:'100'}]).valid,false);
  assert.equal(allocationSummary('0.30',[{amount:'0.10'},{amount:'0.20'}]).remainder,0);
  assert.equal(allocationSummary(500,[{amount:'1.001'}]).valid,false);
  assert.deepEqual(allocationSummary(500,[]),{total:50000,allocated:0,remainder:50000,valid:true});
});
test('Both current permission and explicit case access are required',()=>{
  for(const access of [undefined,false,true])for(const permission of [false,true])
    assert.equal(costFinancialAccess(access,permission),access===true&&permission);
});
