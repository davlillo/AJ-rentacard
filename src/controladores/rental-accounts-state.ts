import {money} from './finanzas';
import type {RentalAccounts} from './rental-lifecycle';

// One decision for the Cuentas stage. Every branch reads canonical persisted facts; none of them
// turns an unknown agreement into zero. `completionTrusted` is the only source of "Cuentas
// saldadas" and of the closing link: a returned open-ended rental with nothing issued stays in
// `undefined-amount` even though its arithmetic pending is zero.
export type RentalAccountsMode='financial-unavailable'|'undefined-amount'|'to-issue'|'to-collect'|
  'settled'|'free-agreement'|'review-overissued';
export type RentalAccountsActionKey='define-amount'|'issue-amount'|'collect'|'close';
export interface RentalAccountsAction{key:RentalAccountsActionKey;label:string;}
export interface RentalAccountsDecision{
  mode:RentalAccountsMode;
  agreed:number|null;charged:number;paid:number;pending:number;pendingIssued:number;pendingToEmit:number;
  settled:boolean;showSettled:boolean;showClose:boolean;showUnknownNotice:boolean;
  canIssue:boolean;canCollect:boolean;showExtension:boolean;showAdvances:boolean;
  status:string;issueHint:string;settledText:string;
  primary:RentalAccountsAction|null;secondary:RentalAccountsAction|null;
}
export interface RentalAccountsFacts{
  accounts:RentalAccounts|null;
  booking:{status:string;rental_state:string;open_ended?:boolean};
  advances?:number;
  // Current permissions: expenses.write for money actions, orders.write for the period command.
  writable:boolean;ordersWrite:boolean;
}

const actions:Record<RentalAccountsActionKey,RentalAccountsAction>={
  'define-amount':{key:'define-amount',label:'Definir importe del alquiler'},
  'issue-amount':{key:'issue-amount',label:'Emitir importe'},
  'collect':{key:'collect',label:'Cobrar'},
  'close':{key:'close',label:'Ir al cierre'},
};

export function rentalAccountsDecision(facts:RentalAccountsFacts):RentalAccountsDecision{
  const {accounts,booking}=facts;
  const advances=facts.advances??0;
  const returned=booking.status==='Confirmada'&&['Devuelto','Cerrado'].includes(booking.rental_state);
  if(!accounts){
    return{mode:'financial-unavailable',agreed:null,charged:0,paid:0,pending:0,pendingIssued:0,
      pendingToEmit:0,settled:false,showSettled:false,showClose:false,showUnknownNotice:false,
      canIssue:false,canCollect:false,showExtension:false,showAdvances:false,
      status:'Información financiera restringida: no hay importes que mostrar. No se puede afirmar que las cuentas estén saldadas.',
      issueHint:'',settledText:'',primary:null,secondary:null};
  }
  const settled=accounts.completionTrusted;
  const free=accounts.agreed===0&&accounts.charged===0;
  const overIssued=accounts.agreed!==null&&Math.round((accounts.covered-accounts.agreed)*100)>0;
  const mode:RentalAccountsMode=overIssued?'review-overissued':settled?(free?'free-agreement':'settled'):
    accounts.agreed===null&&accounts.charged===0?'undefined-amount':
      accounts.pendingIssued>0?'to-collect':
        accounts.pendingToEmit>0?'to-issue':'to-collect';
  const permitted=booking.status==='Confirmada'&&facts.writable&&facts.ordersWrite;
  const canIssue=permitted&&!settled&&(mode==='undefined-amount'||mode==='to-issue'||
    accounts.pendingToEmit>0);
  const canCollect=accounts.pendingIssued>0&&facts.writable;
  const showClose=returned&&settled;
  const showExtension=!returned&&booking.status==='Confirmada';
  const showAdvances=advances>0&&facts.writable;
  const status=accountsStatus(mode,accounts);
  const issueHint=mode==='undefined-amount'
    ?'Indique el importe acordado con el cliente para el período consumido. No se calcula solo desde la tarifa ni desde el reloj.'
    :accounts.pendingToEmit>0?`Queda por emitir ${money(accounts.pendingToEmit)} de lo acordado.`:'';
  const settledText=free?'El acuerdo no tiene importe: no hay nada que emitir ni cobrar.'
    :accounts.agreed===null?'Lo emitido está cobrado: no queda saldo pendiente.'
      :'Lo acordado está emitido y cobrado: no queda saldo pendiente.';
  let primary:RentalAccountsAction|null=null;
  if(mode==='review-overissued')primary=canCollect?actions.collect:null;
  else if(mode==='undefined-amount')primary=canIssue?actions['define-amount']:null;
  else if(mode==='to-issue')primary=canIssue?actions['issue-amount']:null;
  else if(mode==='to-collect')primary=canCollect?actions.collect:canIssue?actions['issue-amount']:null;
  else if(showClose)primary=actions.close;
  let secondary:RentalAccountsAction|null=null;
  if(mode==='to-collect'&&accounts.pendingToEmit>0&&canIssue)secondary=actions['issue-amount'];
  else if(mode==='to-issue'&&canCollect)secondary=actions.collect;
  else if(mode==='undefined-amount'&&canCollect)secondary=actions.collect;
  return{mode,agreed:accounts.agreed,charged:accounts.charged,paid:accounts.paid,pending:accounts.pending,
    pendingIssued:accounts.pendingIssued,pendingToEmit:accounts.pendingToEmit,settled,showSettled:settled,
    showClose,showUnknownNotice:mode==='undefined-amount',canIssue,canCollect,showExtension,showAdvances,
    status,issueHint,settledText,primary,secondary};
}

function accountsStatus(mode:RentalAccountsMode,accounts:RentalAccounts):string{
  if(mode==='review-overissued')
    return `Se emitió ${money(accounts.covered)} y se acordó ${money(accounts.agreed!)}. Revise el acuerdo y los documentos en Cuentas.`;
  if(mode==='undefined-amount')
    return 'No hay un total acordado todavía. Defina el importe del período consumido para emitir el documento de cobro.';
  if(mode==='to-issue')
    return `Pendiente por cobrar: ${money(accounts.pending)}. Falta emitir ${money(accounts.pendingToEmit)} de lo acordado.`;
  if(mode==='to-collect'){
    const issued=`Pendiente por cobrar: ${money(accounts.pendingIssued)} del documento ya emitido.`;
    return accounts.pendingToEmit>0?`${issued} Falta emitir ${money(accounts.pendingToEmit)} de lo acordado.`:issued;
  }
  if(mode==='free-agreement')return 'El acuerdo no tiene importe: no hay nada que emitir ni cobrar.';
  return accounts.agreed===null?'Lo emitido está cobrado: no queda saldo pendiente.'
    :'Lo acordado está emitido y cobrado: no queda saldo pendiente.';
}
