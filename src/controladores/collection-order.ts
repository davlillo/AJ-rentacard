// The order of the collections list. Each operation is as new as its latest money event: the
// newest issued document, or the moment the operation itself was created when nothing was issued.
// The timestamp is always a real date read from the database, never the folio number.
export interface CollectionActivityRow {
  id:string;createdAt?:string|null;issuedOn?:string|null;
}
export type CollectionActivityKind='issued'|'created'|'unknown';
export interface CollectionActivity {
  at:number;kind:CollectionActivityKind;date:string|null;
}

const dateOnly=/^\d{4}-\d{2}-\d{2}$/;

function calendarDate(value:string|undefined|null):{at:number;date:string}|null{
  if(!value)return null;
  const date=value.slice(0,10);
  if(!dateOnly.test(date))return null;
  // A business date is a Salvador calendar day, not a UTC instant: noon anchors it inside the day.
  const at=Date.parse(date+'T12:00:00-06:00');
  if(!Number.isFinite(at)||new Date(at).toLocaleDateString('en-CA',{timeZone:'America/El_Salvador'})!==date)return null;
  return {at,date};
}

function recordInstant(value:string|undefined|null):{at:number;date:string}|null{
  if(!value)return null;
  const date=value.slice(0,10);
  if(!dateOnly.test(date))return null;
  const timezone=/(Z|[+-]\d{2}:\d{2})$/i.test(value)?'':'-06:00';
  const normalized=value.replace(' ','T');
  const hasTime=/T\d{2}:\d{2}/.test(normalized);
  const at=Date.parse(hasTime?normalized+timezone:normalized+'T12:00:00-06:00');
  if(!Number.isFinite(at))return null;
  // The stored instant is UTC: an evening in El Salvador is already the next day there.
  return {at,date:new Date(at).toLocaleDateString('en-CA',{timeZone:'America/El_Salvador'})};
}

export function collectionActivity(row:CollectionActivityRow):CollectionActivity{
  const issued=calendarDate(row.issuedOn);
  const created=recordInstant(row.createdAt);
  if(issued&&created)return issued.at>=created.at?
    {at:issued.at,kind:'issued',date:issued.date}:{at:created.at,kind:'created',date:created.date};
  if(issued)return {at:issued.at,kind:'issued',date:issued.date};
  if(created)return {at:created.at,kind:'created',date:created.date};
  return {at:Number.NEGATIVE_INFINITY,kind:'unknown',date:null};
}

// Newest first. An operation without a readable timestamp never leads the list, and the
// identifier breaks ties so the order is stable across reloads and paginates without jumping.
export function compareCollectionActivity(a:CollectionActivityRow,b:CollectionActivityRow):number{
  const left=collectionActivity(a),right=collectionActivity(b);
  const known=Number(Number.isFinite(right.at))-Number(Number.isFinite(left.at));
  if(known!==0)return known;
  if(Number.isFinite(left.at)&&Number.isFinite(right.at)&&left.at!==right.at)return right.at-left.at;
  return a.id.localeCompare(b.id);
}
