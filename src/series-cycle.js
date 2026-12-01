// A continuous six-day cycle survives the seasonal score boundary.
const shift=(day,n)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
export function seriesTimeline(dates,{start='0001-01-01',end='9999-12-31'}={}){
 let count=0,previous=null,recovery=null,lastClosureDate=null,closedSeries=0;
 const timeline=[];
 for(const date of [...new Set(dates)].sort()){
  if(date>end)break;
  let day=0,isRecovery=false;
  if(recovery===date){isRecovery=true;recovery=null;count=0;previous=null;}
  else {
   if(recovery&&date>recovery){recovery=null;count=0;previous=null;}
   count=previous&&shift(previous,1)===date?count+1:1;
   day=count;previous=date;
   if(day===6){lastClosureDate=date;if(date>=start)closedSeries++;recovery=shift(date,1);count=0;previous=null;}
  }
  timeline.push({date,day,isRecovery,bonus:isRecovery?0:Math.max(day-1,0)});
 }
 const last=timeline.at(-1),isRecovery=lastClosureDate!==null&&shift(lastClosureDate,1)===end;
 const day=isRecovery?0:last&&(last.date===end||shift(last.date,1)===end)?(last.day===6&&last.date!==end?0:last.day):0;
 return {timeline,day,closedSeries,isRecovery,lastClosureDate,activeToday:!!last&&last.date===end};
}
