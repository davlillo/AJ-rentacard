import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Module from 'node:module';
import {compareRentalRegister,rentalRegisterRank,reviewRentalPeriod,
  type PeriodInput} from '../src/controladores/rental-lifecycle';
import {rentalIssuePeriodReason} from '../src/controladores/rental-issue-modal';
import {rentalWorkflow} from '../src/controladores/rental-workflow';
import type {Reservation,Commitment} from '../src/lib/supabase/reservations';

// The components of the app import CSS modules; the node runner only needs their exports.
const extensions=(Module as unknown as {_extensions:Record<string,unknown>})._extensions;
extensions['.css']=(module:{exports:unknown})=>{module.exports=new Proxy({},{get:()=>undefined});};
const read=(path:string)=>readFileSync(path,'utf8');
const PERIODS='src/components/organisms/rental-periods.tsx';
const ACCOUNTS='src/components/organisms/rental-accounts.tsx';
const RECEIPT='src/components/organisms/linked-receipt.tsx';
const CALENDAR='src/components/templates/operational-calendar.tsx';
const FOLIO='src/components/templates/rental-case-screen.tsx';

const booking={id:'rental-1',version:4,status:'Confirmada',rental_state:'Entregado',
  starts_at:'2026-11-02T18:00:00Z',ends_at:'2026-11-09T18:00:00Z',open_ended:false,
  daily_rate:50,total:350,folio_number:12,customer_id:'customer-1',vehicle_id:'vehicle-1',
  customer_snapshot:{name:'Ana Rivas'},vehicle_snapshot:{plate:'P-123',model:'Yaris'},
} as unknown as Reservation;
const period:PeriodInput={startsOn:'2026-11-02',endsOn:'2026-11-08',date:'2026-11-09',
  dueOn:'2026-11-09',amount:'350.00'};

// 1 · The agreement of the period is never asked for.

test('the period is documented without asking for its agreement, with a canonical reason',()=>{
  // The operator types no prose: the review resolves the reason the server requires.
  const payload=reviewRentalPeriod(booking,period,[]).payload;
  assert.equal(payload.reason,rentalIssuePeriodReason('2026-11-02','2026-11-08'));
  assert.equal(payload.reason,'Período acordado del alquiler emitido · 2026-11-02 al 2026-11-08');
  // The server rejects an empty reason, so the derived one is never blank.
  assert.ok(payload.reason.trim().length>0);
  // Every other canonical fact of the payload is untouched.
  assert.equal(payload.amount,'350.00');
  assert.equal(payload.expectedVersion,booking.version);
  assert.equal(payload.startsOn,'2026-11-02');
  assert.equal(payload.endsOn,'2026-11-08');
});

test('an agreement typed by the caller still wins, and an explicitly blank one is a mistake',()=>{
  const typed=reviewRentalPeriod(booking,{...period,reason:'  Acuerdo verbal del cliente  '},[]).payload;
  assert.equal(typed.reason,'Acuerdo verbal del cliente');
  assert.throws(()=>reviewRentalPeriod(booking,{...period,reason:'   '},[]),/acuerdo/);
});

test('neither rental period form asks for the agreement of the period',()=>{
  const periods=read(PERIODS);
  assert.equal(periods.includes('<textarea name="reason"'),false);
  assert.equal(periods.includes('Acuerdo del período'),false);
  // The amount, the dates and the due date are still asked for: only the prose is gone.
  assert.ok(periods.includes('name="amount"'));
  assert.ok(periods.includes('name="dueOn"'));
  // The canonical command and its guards are untouched.
  assert.ok(periods.includes("reservationCommand('period'"));
  assert.ok(periods.includes('reviewRentalPeriod('));
});

// 2 · The emission disappears once nothing is left to issue.

test('the emission action follows the shared accounts decision and never re-emits the same money',()=>{
  const accounts=read(ACCOUNTS);
  // One decision decides the state and the action: no local zero shortcut survives in the section.
  assert.match(accounts,/const decision=rentalAccountsDecision\(\{accounts:allowed\?accounts:null,booking,/);
  assert.match(accounts,/const canIssue=decision\.canIssue;/);
  assert.equal(/pendingToEmit<=0|pending<=0/.test(accounts),false,'the section must not infer the state from a zero');
  // The issuing modal only mounts while the decision allows issuing.
  assert.match(accounts,/\{canIssue&&<Dialog open=\{issuing\} onOpenChange=\{setIssuing\}>/);
  // A revoked guard still discards the open dialog.
  assert.match(accounts,/useEffect\(\(\)=>\{if\(!canIssue\)setIssuing\(false\);\},\[canIssue\]\)/);
});

test('the accounts recompute from onChange, so the emission disappears without a manual reload',()=>{
  const accounts=read(ACCOUNTS);
  // The accounts are derived on every render from the file the parent reloads: there is no local
  // copy of the amounts that could survive a successful emission.
  assert.match(accounts,/const accounts=rentalAccounts\(rentalMoneyEvidence\(file,booking,/);
  assert.ok(accounts.includes('onChange={onChange}'));
  assert.equal(/useState<[^>]*RentalAccounts/.test(accounts),false,'the accounts must not be cached in state');
  // The folio reloads the case file after the command and re-renders the section with it.
  const folio=read(FOLIO);
  assert.match(folio,/<RentalAccounts file=\{visibleFile\} booking=\{booking\} onChange=\{reload\}/);
  assert.match(folio,/const reload=useCallback\(async\(\)=>\{/);
});

// 3 · The reference of a receipt is canonical, never typed.

test('the receipt never asks for a reference and sends a canonical one',()=>{
  const receipt=read(RECEIPT);
  assert.equal(receipt.includes('Referencia del pago'),false);
  assert.equal(receipt.includes("f.get('reference')"),false);
  assert.match(receipt,/export const receiptReference=\(date:string\)=>`Cobro \$\{date\}`\.trim\(\);/);
  // The canonical reference travels in the same payload position as the typed one did, and only
  // for a new receipt: applying an existing payment still carries no reference at all.
  assert.match(receipt,/reference:receiptReference\(date\)/);
  assert.match(receipt,/\.\.\.\(paymentId\?\{paymentId\}:\{method:[^}]*reference:receiptReference\(date\)\}\)/);
  // The method, the receiving account, the amount and the date are still asked for.
  assert.ok(receipt.includes('name="method"'));
  assert.ok(receipt.includes('name="account"'));
  assert.ok(receipt.includes('name="date"'));
  // The collection is still the canonical linked receipt command.
  assert.ok(receipt.includes("execute('money.receipt',payload,key=>recordLinkedReceipt(payload,key))"));
});

test('the canonical reference names the date of the receipt and is never blank',()=>{
  const {receiptReference}=require('../src/components/organisms/linked-receipt') as
    {receiptReference:(date:string)=>string};
  assert.equal(receiptReference('2026-11-09'),'Cobro 2026-11-09');
  assert.ok(receiptReference('').length>0,'a receipt without a readable date still carries a reference');
});

// 4 · The register is ordered and the settled accounts lead to the closing stage.

const commitments:Commitment[]=[];
const at=(label:string,starts:string,id:string):Reservation=>({...booking,id,starts_at:starts,
  ...(label==='Reserva sin confirmar'?{status:'Borrador',rental_state:'Preparado'}:
    label==='Reserva confirmada'?{status:'Confirmada',rental_state:'Preparado'}:
    label==='Alquiler en curso'?{status:'Confirmada',rental_state:'Entregado'}:
    label==='Reserva cancelada'?{status:'Cancelada',rental_state:'Cerrado'}:
    {status:'Confirmada',rental_state:'Devuelto'})} as unknown as Reservation);

test('the register orders pending work first and finished or canceled folios last, newest first inside a bucket',()=>{
  const rows=[
    at('Reserva cancelada','2026-11-01T18:00:00Z','canceled'),
    at('Devuelto · pendiente de liberar','2026-11-01T18:00:00Z','returned'),
    at('Alquiler en curso','2026-11-05T18:00:00Z','active-late'),
    at('Reserva sin confirmar','2026-11-04T18:00:00Z','draft'),
    at('Alquiler en curso','2026-11-03T18:00:00Z','active-early'),
    at('Reserva confirmada','2026-11-02T18:00:00Z','reserved'),
  ];
  const ordered=[...rows].sort((a,b)=>compareRentalRegister(a,b,row=>rentalWorkflow(row as Reservation,commitments)));
  assert.deepEqual(ordered.map(row=>row.id),
    ['draft','reserved','active-late','active-early','returned','canceled']);
  // A canceled folio never outranks live work, whatever its dates are.
  assert.ok(rentalRegisterRank({label:'Reserva cancelada'})>rentalRegisterRank({label:'Alquiler en curso'}));
  assert.ok(rentalRegisterRank({label:'Alquiler finalizado'})>rentalRegisterRank({label:'Devuelto · pendiente de liberar'}));
  // An unknown label is treated as live work, never sunk below the finished ranks.
  assert.ok(rentalRegisterRank({label:'Etiqueta nueva'})<rentalRegisterRank({label:'Alquiler finalizado'}));
});

test('the order is stable and total: equal ranks and dates fall back to the identifier',()=>{
  const twin=(id:string)=>at('Alquiler en curso','2026-11-03T18:00:00Z',id);
  const rank=(row:Reservation)=>rentalWorkflow(row,commitments);
  assert.ok(compareRentalRegister(twin('a'),twin('b'),rank)<0);
  assert.ok(compareRentalRegister(twin('b'),twin('a'),rank)>0);
  assert.equal(compareRentalRegister(twin('a'),twin('a'),rank),0);
  // An unreadable delivery date sorts last inside its rank instead of jumping to the front.
  const unknown=at('Alquiler en curso','infinity','open');
  assert.ok(compareRentalRegister(unknown,twin('a'),rank)>0);
  assert.ok(compareRentalRegister(twin('a'),unknown,rank)<0);
});

test('the register sorts before it paginates, and the filters still decide what is listed',()=>{
  const calendar=read(CALENDAR);
  // The sort is applied to the already filtered rows and the paginator receives the ordered list.
  // It ranks by the same register status the row shows, so a returned folio with open accounts
  // never sinks with the finished ones.
  assert.match(calendar,/usePagination\(reservations\.filter\([\s\S]*?\)\s*\n\s*\.sort\(\(a,b\)=>compareRentalRegister\(a,b,booking=>rentalRegisterWorkflow\(booking,commitments,paymentStatuses\[booking\.id\]\)\)\),query\+category\+commercialLine\)/);
  // The pagination and its reset key are untouched.
  assert.ok(calendar.includes('<Pagination {...bookingPage}/>'));
  assert.ok(calendar.includes('bookingPage.items.map'));
});

test('settled accounts offer the way to the closing stage, with the return as its evidence',()=>{
  const accounts=read(ACCOUNTS);
  // "Saldado" and the way to the closing stage come only from the trusted decision (completionTrusted
  // plus the registered return), never from a zero pending of an undefined amount.
  assert.equal(/const settled=/.test(accounts),false,'the section must not compute its own settled flag');
  assert.match(accounts,/'settled':'Saldado'/);
  // The close action only navigates: it never issues, collects or changes a state.
  const run=accounts.slice(accounts.indexOf('function run('),accounts.indexOf('const button='));
  assert.match(run,/else if\(action\.key==='close'\)onOpenClosing\?\.\(\);/);
  assert.equal(/reservationCommand|execute\(|rentalRpc/.test(run),false,'the closing link must not run a command');
  // The folio wires it to the closing stage of the same ordered flow.
  const folio=read(FOLIO);
  assert.match(folio,/onOpenClosing=\{\(\)=>pickStage\(4\)\}/);
});

// 5 · The agreement block keeps its facts and loses its prose.

test('the agreement block keeps the key facts and moves the long explanations away',()=>{
  const folio=read(FOLIO);
  const agreement=folio.slice(folio.indexOf('aria-label="Acuerdo del alquiler"'),
    folio.indexOf('{(booking.status!==\'Confirmada\''));
  for(const fact of ['Cliente','Vehículo','Entrega prevista','Devolución prevista','Duración',
    'Tarifa diaria','Total acordado']){
    assert.ok(agreement.includes(fact),fact);
  }
  // The prose that explained the block and repeated the rules of the money is gone.
  assert.equal(agreement.includes('Lo pactado con el cliente: quién alquila'),false);
  assert.equal(agreement.includes('Pagar un período no libera el carro'),false);
  // The client document is still offered, now collapsed behind its own optional disclosure.
  assert.match(agreement,/<Disclosure className=\{styles\.optionalBlock\} label="Descargar el detalle para el cliente"/);
  assert.ok(agreement.includes('<RentalDocumentExport'));
  assert.equal((folio.match(/<RentalDocumentExport/g)??[]).length,1);
});

test('the agreement stage leaves one primary action and never invents a state or an amount',()=>{
  const folio=read(FOLIO);
  // The single next action of the stage is the canonical operation card below the agreement.
  assert.match(folio,/\{\(booking\.status!=='Confirmada'\|\|booking\.rental_state==='Preparado'\)&&operation\}/);
  assert.match(folio,/onConfirm=\{\(\)=>\{void mutate\('confirm',\{reservationId:id,expectedVersion:booking\.version\}\);\}\}/);
  // The meaning of the states and of the amounts is read, never rewritten: the folio shows the
  // workflow label, and only says "pendiente de cuentas" while the lifecycle is not complete.
  assert.ok(folio.includes("const stateLabel=flow.label==='Alquiler finalizado'&&lifecycle.current!==4?'Devuelto · pendiente de cuentas':flow.label;"));
  assert.ok(folio.includes('{stateLabel}'));
  assert.ok(folio.includes("money(booking.total)"));
  assert.ok(folio.includes('Sin total final acordado; documentar por períodos'));
});
