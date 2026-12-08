import {createSupabaseBrowserClient} from './client';

// The permissions the workspace asks for. The batch RPC answers all of them in one round trip.
export const sessionPermissionKeys=['customers.read','customers.write','customers.merge','vehicles.read',
  'vehicles.write','orders.read','orders.write','expenses.read','expenses.write','tasks.read',
  'administration.write'] as const;
export interface SessionAccess {permissions:string[];taskAccess:boolean;}
interface AccessClient {rpc(name:string,args?:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>;}

const loadError='No se pudieron cargar los permisos de la sesión. Reintente o vuelva a ingresar.';
function clean(value:unknown):string[]{
  return Array.isArray(value)?[...new Set(value.filter((item):item is string=>typeof item==='string'))].sort():[];
}

// One request when the batch migration is present. A missing migration or a transient failure
// falls back to the canonical per-permission calls, which are the same server rules and surface
// their own visible error. The fallback is logged by code only, never with session data.
export async function loadSessionAccess(client:AccessClient=createSupabaseBrowserClient()):Promise<SessionAccess>{
  const {data,error}=await client.rpc('session_permissions');
  if(!error){
    const payload=data as Partial<SessionAccess>|null;
    if(payload&&Array.isArray(payload.permissions))return{permissions:clean(payload.permissions),taskAccess:!!payload.taskAccess};
    throw new Error('La sesión operativa devolvió permisos ilegibles. Vuelva a ingresar.');
  }
  const failure=error as {code?:string;message?:string};
  console.warn('Session permission batch unavailable',{code:failure.code?String(failure.code):'CONNECTION_ERROR'});
  const responses=await Promise.all(sessionPermissionKeys.map(async permission=>{
    const result=await (permission==='tasks.read'?client.rpc('has_task_access'):client.rpc('has_permission',{permission}));
    if(result.error)throw new Error(loadError);
    return result.data?permission:'';
  }));
  const permissions=responses.filter(Boolean).sort();
  return{permissions,taskAccess:permissions.includes('tasks.read')};
}
