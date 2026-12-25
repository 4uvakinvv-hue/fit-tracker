import {useRef} from 'react';
export default function PrivacyPolicyLink(){
 const dialog=useRef(null);
 return <><a href={import.meta.env.BASE_URL+'privacypolicy.html'} onClick={e=>{if(dialog.current?.showModal){e.preventDefault();dialog.current.showModal();}}}>Политика конфиденциальности</a>
 <dialog ref={dialog} className="glass-card" aria-label="Политика конфиденциальности" style={{width:'min(94%,760px)',maxHeight:'90vh',padding:10,background:'#191f2a',color:'#fff'}}>
  <button type="button" className="secondary-dark" onClick={()=>dialog.current?.close()} aria-label="Закрыть политику">Закрыть ×</button>
  <iframe title="Политика конфиденциальности FORMA" src={import.meta.env.BASE_URL+'privacypolicy.html'} style={{display:'block',border:0,width:'100%',height:'72vh'}}/>
 </dialog></>;
}
