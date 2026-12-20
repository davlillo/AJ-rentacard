'use client';
import {useId} from 'react';

export function VehicleReviewField(){
  const hint=useId();const label=useId();
  return <label className="form-field"><span id={label}>Revisión general del vehículo (360°)</span>
    <textarea name="review" required maxLength={4000} rows={6} aria-labelledby={label} aria-describedby={hint}
      placeholder="Golpes, rayones, vidrios, luces y cualquier otro detalle visible."/>
    <small id={hint} className="field-hint">Anote cómo se ve el vehículo, por fuera y por dentro.</small>
  </label>;
}

export function VehicleReviewNotes({condition,accessories,evidence,km,fuel}:{
  condition:string;accessories?:string;evidence?:string;km:number|null;fuel:number|null;
}){
  const notes=[...new Set([condition,accessories,evidence].filter(Boolean))];
  return <div className="vehicle-review-notes">
    {(km!==null||fuel!==null)&&<p className="field-hint">{[km!==null?`${km.toLocaleString()} km`:null,fuel!==null?`${fuel}% de combustible`:null].filter(Boolean).join(' · ')}</p>}
    {notes.map((note,index)=><p key={index}>{note}</p>)}
  </div>;
}
