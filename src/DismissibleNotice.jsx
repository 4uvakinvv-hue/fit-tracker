import {useRef} from 'react';
export function shouldDismissSwipe(start,end){return !!start&&!!end&&end.x-start.x>=64&&end.x-start.x>Math.abs(end.y-start.y)*1.5;}
export function readDismissedNotice(storage,userId,key){try{return !!userId&&storage.getItem('forma:feed-dismiss:'+userId+':'+key)==='1';}catch{return false;}}
export function saveDismissedNotice(storage,userId,key){try{if(userId)storage.setItem('forma:feed-dismiss:'+userId+':'+key,'1');return !!userId;}catch{return false;}}
export default function DismissibleNotice({onDismiss,children}){
 const start=useRef(null);
 return <section className="glass-card feed-settings" style={{touchAction:'pan-y'}} aria-label="Служебное уведомление" onTouchStart={e=>{if(e.touches.length===1){const t=e.touches[0];start.current={x:t.clientX,y:t.clientY};}else start.current=null;}} onTouchCancel={()=>{start.current=null;}} onTouchEnd={e=>{const t=e.changedTouches[0];if(t&&shouldDismissSwipe(start.current,{x:t.clientX,y:t.clientY}))onDismiss();start.current=null;}}>
 {children}<button type="button" className="secondary-dark" onClick={onDismiss}>Прочитано ✓</button></section>;
}
