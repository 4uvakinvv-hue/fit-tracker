import {bodyweightMode} from './coach-volume.js';
import {exerciseApproaches} from './gym-drafts.js';

export function GymApproachToggle({expanded,onChange,disabled}){
 return <label className="gym-expanded-toggle">По подходам
  <input type="checkbox" role="switch" checked={expanded} disabled={disabled}
   onChange={event=>onChange(event.target.checked)}/>
 </label>;
}

export default function GymResultFields({row,expanded,onExpand,onChange,disabled=false,coach=false}){
 const mode=bodyweightMode(row.exercise);
 const perHand=row.weightBasis==='per_hand';
 const weight=mode==='assisted'?'помощь':mode==='bodyweight'?'отягощение':'вес';
 const weightLabel=perHand&&mode==='external'?'Кг на руку':weight[0].toUpperCase()+weight.slice(1)+', кг';
 const approaches=exerciseApproaches(row);
 const setApproaches=next=>onChange('approaches',next);
 if(expanded)return <>
  <span className="gym-set-count">{approaches.length} подх.</span>
  <div className="gym-approaches">
   {approaches.map((approach,index)=><div className="gym-approach" key={index}>
    <span>№ {index+1}</span>
    {[['reps','повт.'],['weight',perHand&&mode==='external'?'кг на руку':weight+' · кг']].map(([field,label])=>
     <label key={field}>{label}<input type="text" inputMode="decimal" autoComplete="off" className="gym-editable-number" aria-label={`${row.exercise}: подход ${index+1}, ${label}`}
      value={approach[field]??''} disabled={disabled} onChange={event=>setApproaches(approaches.map((item,i)=>i===index?{...item,[field]:event.target.value}:item))}/></label>)}
    <button type="button" aria-label={`Удалить подход ${index+1}`} disabled={disabled}
     onClick={()=>setApproaches(approaches.filter((_,i)=>i!==index))}>−</button>
   </div>)}
   <button type="button" className="secondary-dark" disabled={disabled||approaches.length>=50}
    onClick={()=>setApproaches([...approaches,{reps:'',weight:''}])}>Добавить подход</button>
  </div>
 </>;
 if(Array.isArray(row.approaches))return <button type="button" className="gym-approaches-summary" disabled={disabled} onClick={onExpand}>
  {approaches.length} подх. · по подходам ›
 </button>;

 const fields=[
  ['sets','Подходы',coach?'Подходы':'подходы'],
  ['reps','Повторы',coach?'Повторения, ср.':'повторения'],
  ['weight',weightLabel,coach?weightLabel:weight],
 ];
 return <div className="gym-metrics">
  {fields.map(([field,label,accessibleLabel])=><label key={field} className="gym-metric">
   <span>{label}</span>
   <input type="text" autoComplete="off" className="gym-editable-number" aria-label={`${row.exercise}: ${accessibleLabel}`} inputMode={field==='sets'?'numeric':'decimal'}
    value={row[field]??''} disabled={disabled} onChange={event=>onChange(field,event.target.value)} placeholder="—"/>
  </label>)}
 </div>;
}
