import {useRef} from 'react';
import {shouldDismissSwipe} from './notice-dismiss.js';
export {readDismissedNotice,saveDismissedNotice} from './notice-dismiss.js';
export default function DismissibleNotice({onDismiss,children}){
 const start=useRef(null);
 return <section className="glass-card feed-settings" style={{touchAction:'pan-y'}} aria-label="Служебное уведомление" onTouchStart={e=>{if(e.touches.length===1){const t=e.touches[0];start.current={x:t.clientX,y:t.clientY};}else start.current=null;}} onTouchCancel={()=>{start.current=null;}} onTouchEnd={e=>{const t=e.changedTouches[0];if(t&&shouldDismissSwipe(start.current,{x:t.clientX,y:t.clientY}))onDismiss();start.current=null;}}>
 {children}<button type="button" className="secondary-dark" onClick={onDismiss}>Прочитано ✓</button></section>;
}
