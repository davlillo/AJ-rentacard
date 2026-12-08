import * as XLSX from 'xlsx';
import type {DiaryRow} from '@/lib/supabase/diary';
import {sheet,dateCell,filename} from './excel';
export function exportDiario(rows:DiaryRow[],date:string){const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,sheet(['Fecha','Tipo','Área','Cuenta o caja','Concepto','Importe','Entrada','Salida'],rows.map(r=>[dateCell(r.date),r.kind,r.area,r.account,r.concept,Number(r.amount),Number(r.inflow),Number(r.outflow)]),[0],[5,6,7]),'Movimientos');return {workbook,filename:filename('libro-diario',date)};}
