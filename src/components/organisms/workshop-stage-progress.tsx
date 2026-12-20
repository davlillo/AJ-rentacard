'use client';
import {ArrowRight,Check,FileText,LayoutList} from 'lucide-react';
import type {WorkshopSection,workshopPipeline} from '@/controladores/workshop-pipeline';
import styles from './workshop-stage-progress.module.css';

export interface WorkshopUtility{key:WorkshopSection;label:string;place:'start'|'end';}

// The circles are the only navigation of the folio. The sections that are not stages
// (the summary and the files) are shown in the same row, as utility entries.
export function WorkshopStageProgress({pipeline,onSelect,utilities=[],selected}:{
  pipeline:ReturnType<typeof workshopPipeline>;onSelect:(section:WorkshopSection)=>void;
  utilities?:WorkshopUtility[];selected?:WorkshopSection;
}){
  const start=utilities.filter(utility=>utility.place==='start');
  const end=utilities.filter(utility=>utility.place==='end');
  const total=pipeline.stages.length+utilities.length;
  // Whoever is looking at a finished stage always sees the way to the one that is waiting. The summary
  // has its own «Qué sigue».
  const waiting=pipeline.stages.find(stage=>stage.current);
  const next=waiting&&selected&&selected!=='summary'&&selected!==waiting.key?waiting:undefined;
  const renderUtility=(utility:WorkshopUtility)=><li key={utility.key} className={styles.utility}>
    <button type="button" aria-pressed={selected===utility.key} onClick={()=>onSelect(utility.key)} aria-label={`${utility.label}: sección`}>
      <span className={styles.circle} aria-hidden="true">{utility.key==='documents'?<FileText size={16}/>:<LayoutList size={16}/>}</span>
      <strong>{utility.label}</strong>
    </button>
  </li>;
  return <section className={styles.progress} aria-label="Fases del trabajo">
    <ol style={{gridTemplateColumns:`repeat(${total}, minmax(0, 1fr))`}}>
      {start.map(renderUtility)}
      {pipeline.stages.map((stage,index)=><li key={stage.key}
        className={stage.complete?styles.complete:stage.current?styles.current:''} aria-current={stage.current?'step':undefined}>
        <button type="button" aria-pressed={selected===stage.key} onClick={()=>onSelect(stage.key)}
          aria-label={`${stage.label}: ${stage.complete?'completado':stage.current?'fase actual':'pendiente'}`}>
          <span className={styles.circle} aria-hidden="true">{stage.complete?<Check size={17} strokeWidth={3}/>:index+1}</span>
          <strong>{stage.label}</strong>
        </button>{index<pipeline.stages.length-1&&<span className={styles.rail} aria-hidden="true"/>}
      </li>)}
      {end.map(renderUtility)}
    </ol>
    <p className={styles.now} aria-hidden="true">{[...utilities,...pipeline.stages].find(item=>item.key===selected)?.label}</p>
    {/* One status line only: the description already tells what is missing to collect. */}
    <div className={styles.guide}><p>{pipeline.description}</p>
      {next&&<button type="button" onClick={()=>onSelect(next.key)}>Seguir en {next.label}<ArrowRight size={16} aria-hidden="true"/></button>}</div>
  </section>;
}
