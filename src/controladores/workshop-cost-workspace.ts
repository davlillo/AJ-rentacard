import {cents,splitRemainder} from './linked-money';

export function costFinancialAccess(financialAccess:boolean|undefined,canRead:boolean):boolean{
  return financialAccess===true&&canRead;
}
export function allocationSummary(amount:number|string,lines:{amount:string}[]){
  const total=cents(String(amount));const remainder=splitRemainder(String(amount),lines.map(line=>line.amount));
  return {total,allocated:total===null||remainder===null?null:total-remainder,remainder,
    valid:lines.length===0||remainder===0};
}
