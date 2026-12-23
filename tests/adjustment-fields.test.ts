import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AdjustmentFields} from '../src/components/molecules/adjustment-fields';

const source=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('using a receipt asks for the receipt and not for an account',()=>{
  const html=renderToStaticMarkup(createElement(AdjustmentFields,{accounts:['Caja principal'],receipts:[{id:'r1',label:'REC-00001 · $80.00'}]}));
  assert.match(html,/name="paymentId" required/);
  assert.match(html,/REC-00001/);
  assert.doesNotMatch(html,/refundAccount/);
});
test('money given back always names the account it leaves from',()=>{
  const fields=source('src/components/molecules/adjustment-fields.tsx');
  assert.match(fields,/command==='refund'&&<>[\s\S]*name="refundMethod"[\s\S]*<NamedAccount name="refundAccount"/);
  for(const path of ['src/components/organisms/billing-advanced.tsx','src/components/organisms/grouped-billing.tsx']){
    assert.match(source(path),/<AdjustmentFields/);
    assert.doesNotMatch(source(path),/<input name="refundAccount"/);
    assert.match(source(path),/refundMethod:String/);
  }
});
test('an advance that was never used can be given back without an issued document',()=>{
  const billing=source('src/components/organisms/billing-advanced.tsx');
  assert.match(billing,/free>0&&can\('expenses\.write'\)&&<details><summary>Devolver lo que no se ha usado/);
  assert.match(billing,/submit\('refund',\{paymentId:p\.id,/);
  assert.match(billing,/max=\{free\.toFixed\(2\)\}/);
});
