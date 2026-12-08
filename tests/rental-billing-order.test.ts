import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compareCollectionActivity,collectionActivity} from '../src/controladores/collection-order';
import {rentalBillingByReservation,rentalAmountReading} from '../src/controladores/rental-billing';

const CALENDAR='src/components/templates/operational-calendar.tsx';
const BILLING='src/components/templates/operational-billing.tsx';
const read=(path:string)=>readFileSync(path,'utf8');

test('the collections list is newest first by issued or created date, before filtering',()=>{
  const rows=[
    {id:'old-created',createdAt:'2026-11-01T10:00:00Z'},
    {id:'new-issued',createdAt:'2026-10-01T10:00:00Z',issuedOn:'2026-11-20'},
    {id:'new-created',createdAt:'2026-11-21T10:00:00-06:00'},
    {id:'middle',createdAt:'2026-11-10T10:00:00Z'},
  ];
  assert.deepEqual([...rows].sort(compareCollectionActivity).map(row=>row.id),
    ['new-created','new-issued','middle','old-created']);
  assert.equal(collectionActivity(rows[1]).kind,'issued');
  assert.equal(collectionActivity(rows[0]).kind,'created');
});

test('the order is total: equal dates fall back to the identifier and unknown dates never lead',()=>{
  const twin=(id:string)=>({id,createdAt:'2026-11-10T10:00:00Z'});
  assert.ok(compareCollectionActivity(twin('a'),twin('b'))<0);
  assert.ok(compareCollectionActivity(twin('b'),twin('a'))>0);
  assert.equal(compareCollectionActivity(twin('a'),twin('a')),0);
  const unknown={id:'unknown',createdAt:'not-a-date'};
  assert.ok(compareCollectionActivity(unknown,twin('a'))>0);
  assert.ok(compareCollectionActivity(twin('a'),unknown)<0);
  // A Salvador business date is compared as a day, not as a UTC instant that can cross midnight.
  assert.ok(compareCollectionActivity({id:'day',issuedOn:'2026-11-20'},{id:'before',createdAt:'2026-11-20T01:00:00-06:00'})<0);
});

test('issued billing is grouped per reservation and never invented',()=>{
  const totals=rentalBillingByReservation([
    {reservation_id:'rental',amount:'100.00',balance:'40.00',issued_on:'2026-11-20'},
    {reservation_id:'rental',amount:'50.50',balance:'0.00',issued_on:'2026-11-22'},
    {reservation_id:null,amount:'999',balance:'999',issued_on:'2026-11-25'},
    {reservation_id:'other',amount:'10',balance:'10'},
  ]);
  assert.deepEqual(totals.rental,{issued:150.5,paid:110.5,outstanding:40,documents:2,lastIssuedOn:'2026-11-22'});
  assert.equal(totals.other.documents,1);
  assert.equal(totals.other.lastIssuedOn,null);
});

test('the amount of a row is issued only when a document exists; otherwise it is the agreed price',()=>{
  const issued={issued:150,paid:110,outstanding:40,documents:2,lastIssuedOn:'2026-11-22'};
  assert.deepEqual(rentalAmountReading({agreed:350,openEnded:false,billing:issued,financialAccess:true}),
    {state:'issued',amount:150,agreed:350,issued:150,outstanding:40});
  assert.deepEqual(rentalAmountReading({agreed:350,openEnded:false,billing:undefined,financialAccess:true}),
    {state:'agreed',amount:350,agreed:350,issued:null,outstanding:null});
  assert.equal(rentalAmountReading({agreed:350,openEnded:true,billing:undefined,financialAccess:true}).state,'period');
  assert.equal(rentalAmountReading({agreed:null,openEnded:false,billing:undefined,financialAccess:true}).state,'unknown');
  // Without financial access the agreed price is still readable, but it is never labelled as issued.
  const restricted=rentalAmountReading({agreed:350,openEnded:false,billing:issued,financialAccess:false,paymentStatus:'Pendiente'});
  assert.equal(restricted.state,'agreed');
  assert.equal(restricted.issued,null);
});

test('the rental list labels issued and agreed money separately and keeps the financial guard',()=>{
  const calendar=read(CALENDAR);
  assert.ok(calendar.includes('<th>Acordado / emitido</th>'));
  assert.ok(calendar.includes('solo lo emitido se cobra'));
  assert.equal(calendar.includes('<th>Precio previsto</th>'),false);
  assert.ok(calendar.includes('rentalAmountReading('));
  assert.ok(calendar.includes('financialRead.current?loadReceivables(localToday())'));
  // The calendar owns its reload: the global 15-second workspace poll must not duplicate it.
  assert.equal(calendar.includes('[reload,data]'),false);
  assert.ok(calendar.includes('useEffect(()=>{if(!ordersRead)return;'));
  // A command reloads the agenda and the workspace together, not one after the other.
  assert.ok(calendar.includes('await Promise.all([reload(),refresh()])'));
});

test('the collections screen sorts before pagination and shows the activity date',()=>{
  const billing=read(BILLING);
  assert.ok(billing.includes('.sort(compareCollectionActivity)'));
  assert.equal(billing.includes('.sort((a,b)=>Number(b.active)-Number(a.active))'),false);
  assert.ok(billing.indexOf('.sort(compareCollectionActivity)')<billing.indexOf('usePagination(filtered'));
  assert.ok(billing.includes('collectionActivity(operation)'));
  // Background reloads do not blank the screen; only the first load and the manual refresh spin.
  assert.ok(billing.includes('if(manual)setRefreshing(true);else if(!loadedOnce.current)setLoading(true);'));
  assert.ok(billing.includes('loadedOnce.current=true'));
});
