'use client';
import {money} from '@/controladores/finanzas';
import {lineProgress,type RelationChoice} from '@/controladores/expense-entry';
import type {BudgetExecution} from '@/lib/supabase/budget-execution';
import styles from './expense-relation.module.css';

interface Props {budget:BudgetExecution;choice:RelationChoice|'';onChoice:(choice:RelationChoice)=>void;price:string;onPrice:(price:string)=>void;name:string;}
// «¿De qué es este gasto?» answered with the budget in front: what was planned, what is already
// spent and what is left on every line, then the three honest ways out for what was not foreseen.
export function ExpenseRelation({budget,choice,onChoice,price,onPrice,name}:Props){
  const open=budget.status!=='Entregado';
  const options:{value:RelationChoice;label:string;hint:string;hidden?:boolean}[]=[
    {value:'extra',label:'Cobrárselo al cliente',hint:'Se agrega al presupuesto con su precio',hidden:budget.internal||!open},
    {value:'business',label:budget.internal?'Gasto fuera de lo previsto':'Lo asume el negocio',hint:budget.internal?'Suma al costo del mantenimiento':'Baja la ganancia, el cliente no lo paga'},
    {value:'review',label:'Decidir después',hint:'Queda en la lista de pendientes'},
  ];
  const row=(value:RelationChoice,label:string,detail:React.ReactNode,side?:React.ReactNode)=><label key={value} className={styles.option} data-selected={choice===value||undefined}>
    <input type="radio" name={name} value={value} checked={choice===value} onChange={()=>onChoice(value)}/>
    <span className={styles.text}><strong>{label}</strong><small>{detail}</small></span>{side}</label>;
  return <fieldset className={styles.group}><legend>¿A qué parte del presupuesto corresponde?</legend>
    {budget.lines.map(line=>{const progress=lineProgress(line);
      return row(`line:${line.index}`,line.description,line.planned===null?`Sin costo previsto · gastado ${money(line.actual)}`:`Previsto ${money(line.planned)} · gastado ${money(line.actual)}`,
        progress.left!==null&&<span className={styles.left} data-state={progress.state}>{progress.left<0?`${money(-progress.left)} de más`:progress.left===0?'Completo':`Queda ${money(progress.left)}`}</span>);})}
    {!budget.lines.length&&<p className="field-hint">Este trabajo todavía no tiene presupuesto. Puede agregar el gasto ahora y relacionarlo después.</p>}
    <p className={styles.divider}>No estaba previsto</p>
    {options.filter(option=>!option.hidden).map(option=>row(option.value,option.label,option.hint))}
    {choice==='extra'&&<label className={`form-field ${styles.price}`}><span>Precio para el cliente (USD)</span>
      <input type="number" min="0.01" step="0.01" required value={price} onChange={event=>onPrice(event.target.value)}/>
      <small className="field-hint">Se crea una nueva versión del presupuesto y queda esperando la aprobación del cliente.</small></label>}
  </fieldset>;
}
