export const formatNumber=value=>value==null||!Number.isFinite(Number(value))?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(Number(value));
export const PLANNER_TYPES={gym:'Тренажёрка',bike:'Вело',run:'Бег',hike:'Поход',walk:'Ходьба',workout:'Воркаут',combat:'Единоборства',crossfit:'CrossFit',moto:'Мото',flaneuring:'Фланирование',other:'Другое'};
export const PLANNER_ICONS={gym:'◇',bike:'◎',run:'↗',hike:'△',walk:'↗',workout:'◇',combat:'○',crossfit:'⚡',moto:'◎',flaneuring:'⌁',other:'○'};
export const dayKey=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
export const readDay=key=>new Date(key+'T12:00:00');
export const shiftDate=(key,n)=>{const d=readDay(key);d.setDate(n+d.getDate());return dayKey(d);};
export function calendarDays(month){const first=new Date(month.getFullYear(),month.getMonth(),1,12),offset=(first.getDay()+6)%7,days=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();return Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>shiftDate(dayKey(first),i-offset));}
export const routeTypes=['bike','hike','run','walk','moto','flaneuring'];
export function normalizeWaypoints(points){return (Array.isArray(points)?points:[]).slice(0,5000).filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90);}
export function routeKm(points){const rows=normalizeWaypoints(points);let sum=0;const r=Math.PI/180;for(let i=1;i<rows.length;i++){const [x,y]=rows[i-1],[a,b]=rows[i],h=Math.sin((b-y)*r/2)**2+Math.cos(y*r)*Math.cos(b*r)*Math.sin((a-x)*r/2)**2;sum+=6371*2*Math.asin(Math.sqrt(Math.min(1,h)));}return sum;}
const xmlEscape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function routeGpx(title,points){return '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="FORMA" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>'+xmlEscape(title)+'</name><trkseg>'+normalizeWaypoints(points).map(([lon,lat])=>'<trkpt lat="'+lat+'" lon="'+lon+'"/>').join('')+'</trkseg></trk></gpx>';}
export function ownOrAccepted(links,userId,subject){return subject===userId||(links||[]).some(l=>l.trainer_id===userId&&l.member_id===subject&&l.status==='accepted');}
export function canEditPlan(plan,links,userId){return plan.user_id===userId||(plan.author_id===userId&&ownOrAccepted(links,userId,plan.user_id));}
export function cleanPlan(d){const duration=d.duration_minutes===''||d.duration_minutes==null?null:Number(d.duration_minutes);if(!d.title?.trim()||d.title.length>150||!/^\d{4}-\d{2}-\d{2}$/.test(d.planned_on)||!PLANNER_TYPES[d.activity_type]||(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>10080)))throw Error('Проверь название, дату, вид и длительность.');
 return {planned_on:d.planned_on,activity_type:d.activity_type,title:d.title.trim(),duration_minutes:duration,notes:String(d.notes||'').slice(0,8000),exercises:d.activity_type==='gym'?(d.exercises||[]).filter(r=>r.exercise?.trim()).slice(0,60):[],route_points:routeTypes.includes(d.activity_type)?normalizeWaypoints(d.route_points):[],updated_at:new Date().toISOString()};}
