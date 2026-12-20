import type {DiaryRow} from '../lib/supabase/diary';

export const UNAPPLIED_AREA='Anticipo sin asociar';
// The database calls every customer receipt «Por aplicación». Its links say which part of the business earned it:
// otherwise the workshop would show only expenses and no collections.
export function diaryAreas(row:Pick<DiaryRow,'area'|'source_type'|'links'>):string[]{
  if(row.source_type!=='receipt')return [row.area==='Renta'?'Alquileres':row.area==='Por aplicación'?'Reembolsos':row.area];
  const areas=(row.links??[]).flatMap(link=>link.orderId?['Taller']:link.reservationId?['Alquileres']:[]);
  return areas.length?[...new Set(areas)]:[UNAPPLIED_AREA];
}
