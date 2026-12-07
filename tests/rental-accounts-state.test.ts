import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rentalAccountsDecision,type RentalAccountsFacts} from '../src/controladores/rental-accounts-state';
import type {RentalAccounts} from '../src/controladores/rental-lifecycle';

const base:RentalAccounts={agreed:55,estimate:55,charged:55,paid:55,balance:0,advances:0,
  unissued:0,issued:true,settled:true,pending:0,pendingIssued:0,pendingToEmit:0,covered:55,
  completionTrusted:true};
function decision(accounts:RentalAccounts|null,overrides:Partial<RentalAccountsFacts>={}){
  return rentalAccountsDecision({accounts,booking:{status:'Confirmada',rental_state:'Devuelto'},
    writable:true,ordersWrite:true,...overrides});
}
function accounts(overrides:Partial<RentalAccounts>):RentalAccounts{
  return{...base,...overrides};
}

test('an open-ended rental with no total and nothing issued asks for the amount',()=>{
  const result=decision(accounts({agreed:null,charged:0,paid:0,balance:0,issued:false,settled:false,
    pending:0,pendingIssued:0,pendingToEmit:0,covered:0,completionTrusted:false}));
  assert.equal(result.mode,'undefined-amount');
  assert.equal(result.primary?.key,'define-amount');
  assert.equal(result.canIssue,true);
  assert.equal(result.showSettled,false);
  assert.equal(result.showClose,false);
  assert.equal(result.showUnknownNotice,true);
  assert.match(result.issueHint,/No se calcula solo desde la tarifa ni desde el reloj/);
  assert.doesNotMatch(result.status,/ya está documentado|saldad/i);
});

test('positive unissued, issued unpaid and mixed balances each get one primary action',()=>{
  const unissued=decision(accounts({agreed:55,charged:0,paid:0,balance:0,issued:false,settled:false,
    pending:55,pendingIssued:0,pendingToEmit:55,covered:0,completionTrusted:false}));
  assert.equal(unissued.mode,'to-issue');
  assert.equal(unissued.primary?.key,'issue-amount');
  assert.match(unissued.issueHint,/55/);

  const unpaid=decision(accounts({agreed:55,charged:55,paid:25,balance:30,settled:false,
    pending:30,pendingIssued:30,pendingToEmit:0,covered:55,completionTrusted:false}));
  assert.equal(unpaid.mode,'to-collect');
  assert.equal(unpaid.primary?.key,'collect');
  assert.equal(unpaid.canCollect,true);
  assert.equal(unpaid.secondary,null);

  const mixed=decision(accounts({agreed:100,charged:40,paid:30,balance:10,settled:false,
    pending:70,pendingIssued:10,pendingToEmit:60,covered:40,completionTrusted:false}));
  assert.equal(mixed.mode,'to-collect');
  assert.equal(mixed.primary?.key,'collect');
  assert.equal(mixed.secondary?.key,'issue-amount');
  assert.equal(mixed.canIssue,true);
});

test('only completionTrusted shows the settled card and the closing link',()=>{
  const settled=decision(accounts({}));
  assert.equal(settled.mode,'settled');assert.equal(settled.showSettled,true);
  assert.equal(settled.showClose,true);assert.equal(settled.primary?.key,'close');

  // A returned folio with agreed>0 and charged=0 has zero arithmetic pending but is not settled.
  const notYet=decision(accounts({agreed:55,charged:0,issued:false,settled:false,pendingToEmit:55,
    completionTrusted:false}));
  assert.equal(notYet.showSettled,false);
  assert.equal(notYet.showClose,false);
  assert.notEqual(notYet.status,/saldad/i);

  // Unknown money is never a settlement, even when every displayed amount happens to be zero.
  const restricted=decision(null);
  assert.equal(restricted.mode,'financial-unavailable');
  assert.equal(restricted.showSettled,false);
  assert.equal(restricted.showClose,false);
  assert.equal(restricted.primary,null);
  assert.match(restricted.status,/restringida/);
});

test('an explicit free agreement closes without inventing a document',()=>{
  const free=decision(accounts({agreed:0,charged:0,paid:0,balance:0,issued:false,settled:false,
    pending:0,pendingIssued:0,pendingToEmit:0,covered:0,completionTrusted:true}));
  assert.equal(free.mode,'free-agreement');
  assert.equal(free.showSettled,true);
  assert.equal(free.showClose,true);
  assert.equal(free.canIssue,false);
  assert.match(free.settledText,/no hay nada que emitir ni cobrar/i);
});

test('extension and advance options only appear when they are valid',()=>{
  const returned=decision(accounts({}),{advances:0});
  assert.equal(returned.showExtension,false);
  assert.equal(returned.showAdvances,false);
  const active=decision(accounts({agreed:0,charged:0,issued:false,settled:false,pendingToEmit:0,
    completionTrusted:true}),{booking:{status:'Confirmada',rental_state:'Entregado'},advances:25});
  assert.equal(active.showExtension,true);
  assert.equal(active.showAdvances,true);
  assert.equal(active.showClose,false);
  // Without write permission no money action is offered, but the facts still read truthfully.
  const readOnly=decision(accounts({agreed:55,charged:0,issued:false,settled:false,pendingToEmit:55,
    completionTrusted:false}),{writable:false,ordersWrite:false});
  assert.equal(readOnly.canIssue,false);
  assert.equal(readOnly.primary,null);
});

test('overissued accounts require review instead of showing a settled or empty collection state',()=>{
  const result=decision(accounts({agreed:55,charged:500,paid:500,covered:500,completionTrusted:false}));
  assert.equal(result.mode,'review-overissued');
  assert.equal(result.showSettled,false);
  assert.match(result.status,/Revise el acuerdo y los documentos en Cuentas/);
});
