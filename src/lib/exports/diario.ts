import * as XLSX from 'xlsx';
import type {DiaryRow} from '@/lib/supabase/diary';
import {diaryAreas} from '../../controladores/diary-area';
import {sheet,dateCell,filename} from './excel';
export function exportDiario(rows:DiaryRow[],date:string){const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,sheet(['Fecha','Tipo','Área','Medio de pago','Cuenta o caja','Concepto','Importe','Entrada','Salida'],rows.map(r=>[dateCell(r.date),r.kind,diaryAreas(r).join(' y '),r.method??'',r.account,r.concept,Number(r.amount),Number(r.inflow),Number(r.outflow)]),[0],[6,7,8]),'Movimientos');return {workbook,filename:filename('libro-diario',date)};}
