// How money entered or left. «Crédito» is only a way to acquire: it creates a debt with the
// supplier and never a cash movement, so it is offered for purchases and never for collections.
export const MONEY_METHODS=['Efectivo','Transferencia','Tarjeta'] as const;
export const CREDIT_METHOD='Crédito';
export const UNKNOWN_METHOD='Sin especificar';
export const DEFAULT_ACCOUNT='Caja principal';

export interface MethodMovement {method?:string|null;inflow:number;outflow:number;}
export interface MethodTotal {method:string;income:number;outgoing:number;net:number;count:number;}
export interface MethodUse {method?:string|null;account?:string|null;date?:string;}

const order=(method:string):number=>{
  const known=(MONEY_METHODS as readonly string[]).indexOf(method);
  return known>=0?known:method===UNKNOWN_METHOD?99:50;
};
const cents=(value:number):number=>Math.round(Number(value)*100);

export function methodName(method:string|null|undefined):string{return method?.trim()||UNKNOWN_METHOD;}

// Cents all the way: the breakdown must add up to the same totals of the cash summary.
export function methodTotals(rows:readonly MethodMovement[]):MethodTotal[]{
  const groups=new Map<string,{income:number;outgoing:number;count:number}>();
  for(const row of rows){
    const income=cents(row.inflow),outgoing=cents(row.outflow);
    if(!income&&!outgoing)continue;
    const method=methodName(row.method);const current=groups.get(method)??{income:0,outgoing:0,count:0};
    groups.set(method,{income:current.income+income,outgoing:current.outgoing+outgoing,count:current.count+1});
  }
  return [...groups].map(([method,total])=>({method,income:total.income/100,outgoing:total.outgoing/100,
    net:(total.income-total.outgoing)/100,count:total.count}))
    .sort((a,b)=>order(a.method)-order(b.method)||a.method.localeCompare(b.method));
}

export function knownAccounts(...groups:readonly (readonly (string|null|undefined)[])[]):string[]{
  const names=groups.flat().map(name=>name?.trim()).filter((name):name is string=>!!name);
  return [...new Set([DEFAULT_ACCOUNT,...names])].sort((a,b)=>
    Number(b===DEFAULT_ACCOUNT)-Number(a===DEFAULT_ACCOUNT)||a.localeCompare(b));
}

// Every select offers one account of each type, even before any money moved: a new business
// would otherwise see only the cash box and record its transfers there.
const ACCOUNT_TYPES=[
  {method:'Efectivo',label:'Efectivo · cajas',standard:DEFAULT_ACCOUNT},
  {method:'Transferencia',label:'Banco · transferencias',standard:'Cuenta bancaria'},
  {method:'Tarjeta',label:'Tarjeta · POS',standard:'Tarjeta POS'}] as const;
// shortcut: the type comes from the account's name, until accounts are stored with their own type.
function accountMethod(name:string):string{
  if(/caja|efectivo/i.test(name))return 'Efectivo';
  if(/tarjeta|\bpos\b|visa|mastercard|credomatic/i.test(name))return 'Tarjeta';
  return 'Transferencia';
}
export interface AccountGroup {label:string;accounts:string[];}
export function accountGroups(accounts:readonly string[],method?:string):AccountGroup[]{
  const names=knownAccounts(accounts);
  return [...ACCOUNT_TYPES].sort((a,b)=>Number(b.method===method)-Number(a.method===method)).map(type=>{
    const own=names.filter(name=>accountMethod(name)===type.method);
    return {label:type.label,accounts:own.length?own:[type.standard]};
  });
}

// A transfer or a card never reaches the cash box: recorded there, the box would not match its bills.
// An old record with that mistake is not repeated as a suggestion.
export function cashBoxMismatch(method:string,account:string|null|undefined):boolean{
  return account?.trim()===DEFAULT_ACCOUNT&&(method==='Transferencia'||method==='Tarjeta');
}

// The account last used with the same method is the most likely one. Cash defaults to the main
// box; a transfer or a card without history stays empty, so nobody records it in the wrong place.
export function suggestedAccount(method:string,history:readonly MethodUse[]):string{
  const last=history.filter(use=>use.method===method&&use.account?.trim()&&!cashBoxMismatch(method,use.account))
    .reduce<MethodUse|undefined>((latest,use)=>!latest||(use.date??'')>=(latest.date??'')?use:latest,undefined);
  return last?.account?.trim()??(method==='Efectivo'?DEFAULT_ACCOUNT:'');
}
