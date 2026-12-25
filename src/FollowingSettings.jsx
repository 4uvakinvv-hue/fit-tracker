import {useFollowing} from './use-following.js';
export function FollowSwitch({actorId,following}){
 const enabled=following.ids.includes(actorId);
 return <div className="feed-setting-row"><span>{enabled?'Следить':'Не следить'}</span><button type="button" role="switch" aria-label="Следить за этим участником" aria-checked={enabled} className={enabled?'on':''} disabled={!following.ready||following.busy} onClick={()=>following.toggle(actorId,!enabled)}>{following.ready?(enabled?'Вкл':'Выкл'):'—'}</button>{following.error&&<small role="status">{following.error}</small>}</div>;
}
export default function FollowingSettings({userId}){
 const following=useFollowing(userId);
 return <section className="glass-card" style={{padding:16,marginBottom:12}}><h2>Подписки на участников</h2><p>{following.ready?'Слежу за участниками: '+following.ids.length:'Загружаем подписки…'}</p><p>Если отписаться от всех, прежние события останутся в ленте, новые не появятся до подписки. Новые участники также не будут включаться автоматически.</p>
 <button type="button" className="secondary-button" disabled={!following.ready||following.busy} onClick={()=>{if(window.confirm('Отписаться от всех? Старые события останутся, новые будут скрыты.'))void following.unfollowAll();}}>Отписаться от всех</button>{following.error&&<small role="status">{following.error}</small>}</section>;
}
