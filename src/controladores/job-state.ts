// The database keeps a short internal status: an approved job is still stored as «Diagnóstico» and a finished
// one as «Control de calidad». Every screen shows this derived state instead, so the words match the stages.
export const jobStates=['Presupuesto','En diagnóstico','En trabajo','Listo para entregar','Entregado'] as const;

export interface JobStateSource{status:string;active_estimate_id?:string|null;}

export function jobState({status,active_estimate_id}:JobStateSource):string{
  if(status==='Control de calidad')return 'Listo para entregar';
  if(status==='En proceso')return 'En trabajo';
  if(status==='Diagnóstico')return active_estimate_id?'En trabajo':'En diagnóstico';
  return status;
}

const tones:Record<string,string>={'En diagnóstico':'amber','En trabajo':'blue','Listo para entregar':'green'};
export const jobStateTone=(state:string):string=>tones[state]??'gray';
