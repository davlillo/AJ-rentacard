import * as XLSX from 'xlsx';

export type Cell = string | number | Date | null;
export function sheet(headers:string[], rows:Cell[][], dates:number[]=[], money:number[]=[]):XLSX.WorkSheet {
  const ws=XLSX.utils.aoa_to_sheet([headers,...rows],{cellDates:true});
  ws['!cols']=headers.map((h,i)=>({wch:Math.min(42,Math.max(14,h.length+3,...rows.map(row=>String(row[i]??'').length+2)))}));
  ws['!autofilter']={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:Math.max(0,rows.length),c:headers.length-1}})};
  rows.forEach((_,r)=>{for(const c of dates){const cell=ws[XLSX.utils.encode_cell({r:r+1,c})];if(cell)cell.z='dd/mm/yyyy';}for(const c of money){const cell=ws[XLSX.utils.encode_cell({r:r+1,c})];if(cell)cell.z='"$"#,##0.00;[Red]("$"#,##0.00)';}});
  return ws;
}
export function dateCell(value:string|null|undefined):Date|null {if(!value)return null;const date=new Date(value.slice(0,10)+'T12:00:00Z');return Number.isNaN(date.getTime())?null:date;}
export function filename(prefix:string,date:string):string{return `${prefix}-${date}.xlsx`;}
