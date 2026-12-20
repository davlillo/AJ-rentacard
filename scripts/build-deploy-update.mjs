// Joins every migration newer than the deploy schema into the one file a person pastes in the SQL Editor.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const FIRST_MIGRATION='20261125000100';
export const UPDATE_FILE='supabase/deploy/aj-actualizacion.sql';
const MIGRATIONS='supabase/migrations';
const withoutCarriageReturn=text=>text.replace(/\r\n/g,'\n');

export function deployUpdate(){
  const files=readdirSync(MIGRATIONS).filter(file=>file.endsWith('.sql')&&file>=FIRST_MIGRATION).sort();
  const blocks=files.map(file=>`-- ===== ${file} =====\n${withoutCarriageReturn(readFileSync(`${MIGRATIONS}/${file}`,'utf8')).trim()}\n`);
  return `-- AJ Rent a Car: cambios posteriores a aj-esquema.sql, en orden.
-- Archivo generado con: node scripts/build-deploy-update.mjs
-- Ejecutar completo y una sola vez. Si algo falla, no se aplica nada.
begin;
set local search_path to public;

${blocks.join('\n')}
commit;
`;
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href)writeFileSync(UPDATE_FILE,deployUpdate());
