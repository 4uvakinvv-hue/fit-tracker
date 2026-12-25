import SeasonalAtmosphere from './SeasonalAtmosphere.jsx';
import DirectUpdatePanel from './DirectUpdatePanel.jsx';
import {useAppUpdate} from './use-app-update.js';
import AdminDiagnostics from './AdminDiagnostics.jsx';
import {diagnostics,diagnosticDevice} from './diagnostics.js';
import {uploadWorkout,mapSavedPlan,createWorkoutRetryGate} from './workout-sync.js';
import {feedEventDateLabel} from './feed-date.js';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DesktopNav, DesktopDashboard, DesktopNutrition, DesktopPersonalDetails, useDesktopViewport } from './DesktopWorkspace.jsx';
const DesktopPlanner=lazy(()=>import('./DesktopPlanner.jsx'));
import { supabase, getSharedSession, requireRemoteSession } from './supabase.js';
import {createSyncManager,createReadApi,classifySyncError,networkNotice} from './sync-manager.js';
import {useFeedEvents} from './use-feed-events.js';
import BrandWordmark from './BrandWordmark.jsx';
import {readStoredSession,readSnapshot,patchSnapshot,queueItems,enqueue,overlaySessions,overlayTemplates,overlaySchedule,drainOutbox,clearCoachCache} from './offline-store.js';
import {fetchCoachBundle} from './coach-offline.js';
import {webPushSupported,enableAdminWebPush,isAdminWebPushActive,disableAdminWebPush,clearOtherAdminWebPush} from './admin-web-push.js';
import Challenges from './Challenges.jsx';
import Forma100, {useForma100} from './Forma100.jsx';
import {favoriteActivities,forma100Day,forma100Days} from './challenge-progress.js';
import TrainerModal from './TrainerModal.jsx';
import GymTraining from './GymTraining.jsx';
import {GROUPS,todayMoscow,setManualGroup} from './gym-drafts.js';
import {monthlyTemplates,repeatTemplate} from './gym-monthly.js';
import TrainerWorkout from './TrainerWorkout.jsx';
import ProfileName from './ProfileName.jsx';
import DeleteAccount from './DeleteAccount.jsx';
import {clearDeletedAccountStorage,PROTECTED_FORMA_OWNER} from './delete-account.js';
import {ProfileAvatar,ProfileAvatarEditor} from './ProfileAvatar.jsx';
import FeedPrivacySettings from './FeedPrivacySettings.jsx';
import PrivacyPolicyLink from './PrivacyPolicyLink.jsx';
import DismissibleNotice,{readDismissedNotice,saveDismissedNotice} from './DismissibleNotice.jsx';
import {useFollowing,fetchFollowing} from './use-following.js';
import FollowingSettings,{FollowSwitch} from './FollowingSettings.jsx';
import {rowVolume} from './coach-volume.js';
import { stepsReadStart, normalizeStepSamples, stepsFreshness, stepsStatusText, sumStepSamplesByDate, selectStepRows, nativeStepRows, changedStepRows, nextHourly55 } from './steps-sync.js';
import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { BackgroundGeolocation } from '@capgo/background-geolocation';
import { Health } from '@capgo/capacitor-health';
import { SystemSteps } from './step-counter.js';
import {readSystemSteps,stepDeadline,queueStepObservations,readPendingSteps,pendingStepUploads,displayStepRows,acknowledgeSteps} from './system-steps.js';
import { Flaneuring } from './flaneuring.js';
import { sanitizeGpsPoints } from './gps-protection.js';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { LocalNotifications } from '@capacitor/local-notifications';
import {visibleRatedMembers,countUnread,newAdminNotifications,notificationId} from './admin-notifications.js';
import {seriesTimeline} from './series-cycle.js';
import { Share } from '@capacitor/share';
import gymPhoto from './assets/activities/gym.webp';
import outdoorPhoto from './assets/activities/outdoor.webp';
import workoutPhoto from './assets/activities/workout.webp';
import combatPhoto from './assets/activities/combat.webp';
import crossfitPhoto from './assets/activities/crossfit.webp';
import hikePhoto from './assets/activities/hike.webp';
import stepsPhoto from './assets/activities/steps.webp';
import seriesPhoto from './assets/activities/series.webp';
import motoPhoto from './assets/activities/moto.webp';
import approvedGymCard from './assets/activities/approved-gym.png';
import approvedOutdoorCard from './assets/activities/approved-outdoor.png';
import approvedWorkoutCard from './assets/activities/approved-workout.png';
import approvedCombatCard from './assets/activities/approved-combat.png';
import approvedCrossfitCard from './assets/activities/approved-crossfit.png';


const APP_VERSION = '3.7';
const STORE_BUILD=import.meta.env.VITE_FORMA_STORE_BUILD==='1';
async function sendDiagnosticReport(p_user_id,p_report){
  const {data,error}=await supabase.rpc('forma_report_diagnostics_v1',{p_user_id,p_report});
  return !error&&data===true;
}
const ANDROID_APK_URL = 'https://github.com/4uvakinvv-hue/fit-tracker/releases/download/android-signed-current/forma-android.apk';
const IOS_INSTALL_URL = 'https://4uvakinvv-hue.github.io/fit-tracker/';
const AUTH_RECOVERY_REDIRECT_URL = 'https://4uvakinvv-hue.github.io/fit-tracker/';

const OUTDOOR_MODES = [
  { id: 'bike', label: 'Вело', icon: '🚴', accent: 'amber', bonusAvgLimit: 50 },
  { id: 'run', label: 'Бег', icon: '🏃', accent: 'run', bonusAvgLimit: 30 },
  { id: 'hike', label: 'ПВД / Поход', icon: '△', accent: 'hike' },
  { id: 'moto', label: 'Мото', icon: '🏍️', accent: 'moto' },
  { id: 'flaneuring', label: 'Фланирование', icon: '🧭', accent: 'flaneuring' },
];

const ACTIVITIES = [
  { id: 'gym', label: 'Тренажёрка', icon: '🏋︎', accent: 'violet' },
  { id: 'outdoor', label: 'GPS / улица', icon: '⌁', accent: 'amber' },
  { id: 'workout', label: 'Воркаут', icon: '┬', accent: 'coral' },
  { id: 'combat', label: 'Единоборства', icon: '🥊', accent: 'combat' },
  { id: 'crossfit', label: 'CrossFit', icon: '⚡', accent: 'crossfit' },
];

// Statistics backgrounds are bundled for offline Android and PWA use.
const STAT_PHOTOS = { workout:workoutPhoto,
  combat:combatPhoto, crossfit:crossfitPhoto, bike:outdoorPhoto, hike:hikePhoto,
  steps:stepsPhoto, run:seriesPhoto, moto:motoPhoto, flaneuring:stepsPhoto };

const HOME_ACTIVITY_PHOTOS = {gym:gymPhoto,outdoor:outdoorPhoto,workout:workoutPhoto,combat:combatPhoto,crossfit:crossfitPhoto};

// Pixel-exact crops of the owner's final approved 25.11.2026 activity-picker mockup.
// These assets include approved typography; never overlay duplicate glyphs or labels.
const APPROVED_PICKER_CARDS = {gym:approvedGymCard,outdoor:approvedOutdoorCard,workout:approvedWorkoutCard,combat:approvedCombatCard,crossfit:approvedCrossfitCard};

const GYM_GROUPS = [
  { id: 'chest', label: 'Грудь', icon: '◈' },
  { id: 'back', label: 'Спина', icon: '╫' },
  { id: 'legs', label: 'Ноги', icon: '⋔' },
  { id: 'custom', label: 'Своё', icon: '✦' },
];

const BASE_EXERCISES = {
  chest: ['Жим штанги лёжа','Жим гантелей лёжа','Жим в тренажёре','Отжимания на брусьях','Отжимания с весом','Жим штанги на наклонной'],
  back: ['Подтягивания','Тяга вертикального блока','Тяга горизонтального блока','Тяга штанги в наклоне','Тяга гантели к поясу','Становая тяга'],
  legs: ['Приседания со штангой','Жим ногами','Выпады','Румынская тяга','Болгарские выпады','Гакк-присед'],
};

const ACCESSORY_EXERCISES = [
  'Махи гантелей в стороны','Жим гантелей сидя','Разведения в наклоне','Тяга каната к лицу',
  'Подъём гантелей на бицепс','Сгибание рук со штангой','Французский жим','Разгибание рук на блоке',
  'Скручивания на пресс','Подъём ног на пресс','Подъёмы на носки',
];

function localDateKey(date=new Date()){
  const y=date.getFullYear();
  const m=String(date.getMonth()+1).padStart(2,'0');
  const d=String(date.getDate()).padStart(2,'0');
  return `${y}-${m}-${d}`;
}
function dateFromKey(key){const [y,m,d]=key.split('-').map(Number);return new Date(y,m-1,d,12);}
function addDays(date,amount){const r=new Date(date);r.setDate(r.getDate()+amount);return r;}
function mondayOf(date){
  const r=new Date(date);
  const offset=(r.getDay()+6)%7;
  r.setDate(r.getDate()-offset);
  r.setHours(12,0,0,0);
  return r;
}
function addMonths(date,amount){const r=new Date(date);r.setMonth(r.getMonth()+amount);return r;}
function addYears(date,amount){const r=new Date(date);r.setFullYear(r.getFullYear()+amount);return r;}
function daysBetween(a,b){return Math.round((dateFromKey(b)-dateFromKey(a))/86400000);}
function formatDate(key,options={day:'numeric',month:'long'}){return new Intl.DateTimeFormat('ru-RU',options).format(dateFromKey(key));}
function formatDateShort(key){return new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'}).format(dateFromKey(key));}
function activityMeta(type){
  return ACTIVITIES.find(a=>a.id===type)
    ||OUTDOOR_MODES.find(a=>a.id===type)
    ||(type==='walk'?{id:'walk',label:'Прогулка',icon:'🚶',accent:'green'}:null)
    ||(type==='steps'?{id:'steps',label:'Шаги',icon:'👣',accent:'green'}:null);
}
function activityLabel(item){return item?.customTitle||activityMeta(item?.type)?.label||'';}
const ALL_GYM_EXERCISES=[...new Set([...Object.values(BASE_EXERCISES).flat(),...ACCESSORY_EXERCISES,
  'Горизонтальная тяга с опорой груди','Сгибание ног в тренажёре','Сгибание рук на бицепс в блоке',
])];

function makeRows(n){return Array.from({length:n},()=>({exercise:'',sets:'',reps:'',weight:'',comment:''}));}
function normalizeRows(rows,n){return Array.from({length:n},(_,i)=>({
  exercise:rows?.[i]?.exercise||'',
  sets:rows?.[i]?.sets??'',
  reps:rows?.[i]?.reps??'',
  weight:rows?.[i]?.weight??'',
  comment:rows?.[i]?.comment||''
}));}
function rowTonnage(row){return rowVolume(row)??0;}
function workoutTonnage(baseRows=[],extraRows=[]){
  return [...baseRows,...extraRows].reduce((sum,row)=>sum+rowTonnage(row),0);
}
function formatKg(value){return Math.round(Number(value)||0).toLocaleString('ru-RU');}
function stepPoints(steps){
  return Math.max(0,Number(steps)||0)>=15000?5:0;
}
function mapSession(row){
  return {
    ...row,
    gymGroup:row.gym_group,baseRows:row.base_rows||[],extraRows:row.extra_rows||[],
    workoutText:row.workout_text||'',combatType:row.combat_type||'',
    hikeDays:Number(row.hike_days)||0,hikeDistance:Number(row.hike_distance)||0,
    ratingEligible:row.rating_eligible===true,trackingMode:row.tracking_mode||'manual',
    gpsVerified:row.gps_verified===true,movingDuration:Number(row.moving_duration)||0,
    avgSpeed:row.avg_speed==null?null:(Number(row.avg_speed)||0),maxSpeed:Number(row.max_speed)||0,
    routePoints:Array.isArray(row.route_points)?row.route_points:[],
    startedAt:row.started_at||null,endedAt:row.ended_at||null,
    editedAt:row.edited_at||null,distanceCorrected:row.distance_corrected===true,
    stopDuration:Number(row.stop_duration)||0,stopCount:Number(row.stop_count)||0,
    transportDistance:Number(row.transport_distance)||0,
    walkingDistance:Number(row.walking_distance)||0,
    elevationGain:Number(row.elevation_gain)||0,
    elevationMin:row.elevation_min==null?null:Number(row.elevation_min),
    elevationMax:row.elevation_max==null?null:Number(row.elevation_max),
    autoEnded:row.auto_ended===true,
    gpsFilteredPoints:Number(row.gps_filtered_points)||0,
    gpsDiscontinuities:Number(row.gps_discontinuities)||0,
    gpsSpoofDetected:row.gps_spoof_detected===true,
    confirmed:row.confirmed!==false,
  };
}
function isFuture(key){return key>localDateKey();}
function isQualifyingSession(s){return s.confirmed!==false&&s.date<=localDateKey()&&(s.type!=='walk'||Number(s.steps||0)>=10000);}
function isRatingSession(s){return s.confirmed!==false&&s.ratingEligible===true&&s.date<=localDateKey()&&['gym','bike','run','workout','hike','combat','crossfit','moto','flaneuring'].includes(s.type);}
function isStatsSession(s){return s.confirmed!==false&&s.date<=localDateKey();}
function isHistorySession(s){return s.confirmed!==false&&s.date<=localDateKey();}
function ratingActiveDates(sessions,dailySteps=[],expeditionDays=[]){
  const set=new Set();
  sessions.filter(isRatingSession).forEach(s=>set.add(s.date));
  dailySteps.filter(x=>Number(x.steps||0)>=15000&&x.date<=localDateKey()).forEach(x=>set.add(x.date));
  expeditionDays.filter(x=>x.verified!==false&&x.event_date<=localDateKey()).forEach(x=>set.add(x.event_date));
  return [...set].sort();
}
function streakState(sessions,dailySteps=[],expeditionDays=[],asOfKey=localDateKey()){
  const season=seasonMeta(dateFromKey(asOfKey));
  const dates=ratingActiveDates(sessions,dailySteps,expeditionDays);
  return seriesTimeline(dates,{start:season.start,end:asOfKey});
}
function displayedStreakState(sessions,dailySteps=[],expeditionDays=[],asOfKey=localDateKey()){
  const confirmed=streakState(sessions,dailySteps,expeditionDays,asOfKey);
  const local=sessions.map(s=>s.pending_sync&&s.pending_rating_eligible===true?{...s,ratingEligible:true}:s);
  const estimated=streakState(local,dailySteps,expeditionDays,asOfKey);
  const provisional=estimated.day!==confirmed.day||estimated.isRecovery!==confirmed.isRecovery||estimated.activeToday!==confirmed.activeToday;
  return {...estimated,provisional};
}
function currentStreakLength(sessions,dailySteps=[],expeditionDays=[]){return streakState(sessions,dailySteps,expeditionDays).day;}
function gpsBonusForSession(s){
  if(!s?.gpsVerified||s.avgSpeed==null)return 0;
  const distance=Number(s.distance||s.hikeDistance||0);
  const avg=Number(s.avgSpeed);
  return s.type==='bike'&&distance>100&&Number.isFinite(avg)&&avg<=50?5:0;
}
function canEditSession(s){
  if(!s?.created_at)return false;
  const created=new Date(s.created_at).getTime();
  return Number.isFinite(created)&&Date.now()-created<=24*60*60*1000;
}
function average(values){const clean=values.map(Number).filter(Number.isFinite);return clean.length?clean.reduce((a,b)=>a+b,0)/clean.length:0;}
function haversineKm(a,b){
  const R=6371,rad=n=>n*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
  const s=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(s)));
}
function classifyHikeRoute(points=[]){
  const out=points.map(p=>({...p,segment:'walk'}));
  let candidate=[],candidateSeconds=0,inTransport=false;
  const markCandidate=()=>{candidate.forEach(i=>{if(out[i])out[i].segment='transport';});};
  for(let i=1;i<out.length;i++){
    const a=out[i-1],b=out[i],dt=Math.max(0,(Number(b.t)-Number(a.t))/1000);
    if(dt<=0||dt>180||b.breakBefore){candidate=[];candidateSeconds=0;inTransport=false;continue;}
    const km=haversineKm(a,b),derived=km/(dt/3600);
    const device=Number.isFinite(Number(b.speedKmh))?Math.max(0,Number(b.speedKmh)):null;
    const speed=device==null?derived:device;
    if(speed>10){
      candidate.push(i);candidateSeconds+=dt;
      if(inTransport||candidateSeconds>=45){inTransport=true;markCandidate();}
    }else{
      candidate=[];candidateSeconds=0;inTransport=false;
    }
  }
  return out;
}
function median(values=[]){
  const list=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!list.length)return null;
  const mid=Math.floor(list.length/2);
  return list.length%2?list[mid]:(list[mid-1]+list[mid])/2;
}
function summarizeFlaneuringRoute(points=[],startedAt=null,endedAt=null){
  if(!Array.isArray(points)||!points.length){
    const startMs=Number(startedAt)||0,endMs=Number(endedAt)||startMs;
    return {points:[],distance:0,walkingDistance:0,transportDistance:0,totalSeconds:Math.max(0,(endMs-startMs)/1000),avgSpeed:0,maxSpeed:0,elevationGain:0,elevationMin:null,elevationMax:null,filteredPoints:0,discontinuities:0,spoofDetected:false};
  }
  const sanitized=sanitizeGpsPoints(points,'flaneuring');
  const prepared=sanitized.points.map(p=>({...p,segment:'walk'}));
  let distance=0,walkingDistance=0,transportDistance=0,maxSpeed=0;
  for(let i=1;i<prepared.length;i++){
    const a=prepared[i-1],b=prepared[i],dt=Math.max(0,(Number(b.t)-Number(a.t))/1000);
    if(dt<=0||b.breakBefore)continue;
    const km=haversineKm(a,b);
    const derived=km/(dt/3600);
    const device=Number.isFinite(Number(b.speedKmh))?Math.max(0,Number(b.speedKmh)):null;
    const observed=device==null?derived:device;
    maxSpeed=Math.max(maxSpeed,observed);
    const transport=observed>6;
    b.segment=transport?'transport':'walk';
    if(!Number.isFinite(km)||km<0||observed>350)continue;
    const stationaryJitter=observed<0.8&&km<0.05;
    if(stationaryJitter)continue;
    distance+=km;
    if(transport)transportDistance+=km;else walkingDistance+=km;
  }

  const altitudeRows=prepared
    .map((p,i)=>({i,alt:Number(p.altitude),acc:p.altitudeAccuracy==null?null:Number(p.altitudeAccuracy),breakBefore:p.breakBefore===true}))
    .filter(x=>Number.isFinite(x.alt)&&(x.acc==null||!Number.isFinite(x.acc)||x.acc<=35));
  const smoothed=[];
  for(let j=0;j<altitudeRows.length;j++){
    const vals=[];
    for(let k=Math.max(0,j-1);k<=Math.min(altitudeRows.length-1,j+1);k++){
      if(k!==j&&altitudeRows[k].breakBefore)continue;
      vals.push(altitudeRows[k].alt);
    }
    const value=median(vals);
    if(value!=null)smoothed.push({value,breakBefore:altitudeRows[j].breakBefore});
  }
  let elevationGain=0,elevationMin=null,elevationMax=null;
  if(smoothed.length){
    const altitudeValues=smoothed.map(x=>x.value);
    elevationMin=Math.min(...altitudeValues);
    elevationMax=Math.max(...altitudeValues);
    for(let i=1;i<smoothed.length;i++){
      if(smoothed[i].breakBefore)continue;
      const delta=smoothed[i].value-smoothed[i-1].value;
      if(delta>=2.5)elevationGain+=delta;
    }
  }
  const firstTime=Number(prepared[0]?.t)||0,lastTime=Number(prepared[prepared.length-1]?.t)||firstTime;
  const startMs=Number(startedAt)||firstTime,endMs=Number(endedAt)||lastTime;
  const totalSeconds=Math.max(0,(endMs-startMs)/1000);
  const avgSpeed=totalSeconds>0?distance/(totalSeconds/3600):0;
  return {
    points:prepared,distance,walkingDistance,transportDistance,totalSeconds,
    avgSpeed,maxSpeed,elevationGain,
    elevationMin:elevationMin==null?null:elevationMin,
    elevationMax:elevationMax==null?null:elevationMax,
    filteredPoints:sanitized.filteredPoints,
    discontinuities:sanitized.discontinuities,
    spoofDetected:sanitized.spoofDetected
  };
}
function flaneuringPayload(nativeResult={}){
  const points=Array.isArray(nativeResult.points)?nativeResult.points:[];
  const summary=summarizeFlaneuringRoute(points,nativeResult.startedAt,nativeResult.endedAt);
  const startMs=Number(nativeResult.startedAt)||Date.now(),endMs=Number(nativeResult.endedAt)||Date.now();
  return {
    draftId:nativeResult.sessionId||undefined,
    type:'flaneuring',
    date:localDateKey(new Date(startMs)),
    title:'Фланирование',
    distance:summary.distance,
    walkingDistance:summary.walkingDistance,
    transportDistance:summary.transportDistance,
    duration:Math.max(0,Math.round((endMs-startMs)/1000)),
    movingDuration:null,
    avgSpeed:summary.avgSpeed,
    maxSpeed:summary.maxSpeed,
    elevationGain:summary.elevationGain,
    elevationMin:summary.elevationMin,
    elevationMax:summary.elevationMax,
    routePoints:compactRoutePoints(summary.points),
    startedAt:new Date(startMs).toISOString(),
    endedAt:new Date(endMs).toISOString(),
    trackingMode:'flaneuring_native',
    gpsVerified:true,
    autoEnded:nativeResult.autoEnded===true,
    gpsFilteredPoints:Math.max(Number(nativeResult.filteredPoints)||0,Number(summary.filteredPoints)||0),
    gpsDiscontinuities:Number(summary.discontinuities)||0,
    gpsSpoofDetected:nativeResult.filteredPoints>0||summary.spoofDetected===true,
    ratingEligible:true,
  };
}
function summarizeRoute(points=[],type='bike'){
  const sanitized=sanitizeGpsPoints(points,type);
  if(sanitized.points.length<2)return {points:[...sanitized.points],distance:0,totalSeconds:0,movingSeconds:0,stopSeconds:0,stopCount:0,transportDistance:0,avgSpeed:0,maxSpeed:0,filteredPoints:sanitized.filteredPoints,discontinuities:sanitized.discontinuities,spoofDetected:sanitized.spoofDetected};
  const prepared=type==='hike'?classifyHikeRoute(sanitized.points):sanitized.points.map(p=>({...p}));
  let distance=0,movingSeconds=0,stopSeconds=0,stopCount=0,transportDistance=0,maxSpeed=0,candidateStop=0,candidateDistance=0;
  const stopLogic=type==='bike'||type==='run'||type==='moto';
  const threshold=type==='bike'?1.8:type==='run'?1.0:3.0;
  const minStopSeconds=type==='moto'?120:10;
  const flushCandidate=()=>{if(candidateStop>=minStopSeconds){stopSeconds+=candidateStop;stopCount+=1;}else{movingSeconds+=candidateStop;distance+=candidateDistance;}candidateStop=0;candidateDistance=0;};
  for(let i=1;i<prepared.length;i++){
    const a=prepared[i-1],b=prepared[i],dt=Math.max(0,(Number(b.t)-Number(a.t))/1000);if(dt<=0||b.breakBefore)continue;
    const km=haversineKm(a,b),derived=km/(dt/3600),device=Number.isFinite(Number(b.speedKmh))?Math.max(0,Number(b.speedKmh)):null,observed=device==null?derived:device;
    maxSpeed=Math.max(maxSpeed,observed);
    if(type==='hike'){
      if(b.segment==='transport'){transportDistance+=km;continue;}
      distance+=km;movingSeconds+=dt;continue;
    }
    if(!stopLogic){distance+=km;movingSeconds+=dt;continue;}
    const accuracyOk=(a.accuracy==null||Number(a.accuracy)<=60)&&(b.accuracy==null||Number(b.accuracy)<=60);
    if(dt>(type==='moto'?240:15)){flushCandidate();distance+=km;movingSeconds+=dt;continue;}
    const jitterLimit=type==='moto'?0.015:0.006;
    const stationary=accuracyOk&&observed<threshold&&km<jitterLimit;
    if(stationary){candidateStop+=dt;candidateDistance+=km;}else{flushCandidate();distance+=km;movingSeconds+=dt;}
  }
  flushCandidate();
  const totalSeconds=Math.max(0,(Number(prepared[prepared.length-1].t)-Number(prepared[0].t))/1000);
  movingSeconds=Math.max(0,Math.min(totalSeconds,movingSeconds));
  const avgSpeed=movingSeconds>0?distance/(movingSeconds/3600):0;
  return {points:prepared,distance,totalSeconds,movingSeconds,stopSeconds,stopCount,transportDistance,avgSpeed,maxSpeed,filteredPoints:sanitized.filteredPoints,discontinuities:sanitized.discontinuities,spoofDetected:sanitized.spoofDetected};
}
function compactRoutePoints(points=[],max=1200){
  if(points.length<=max)return points;
  const stride=Math.ceil(points.length/max),out=points.filter((_,i)=>i%stride===0);
  if(out[out.length-1]!==points[points.length-1])out.push(points[points.length-1]);return out;
}
const GPS_PENDING_STORAGE_KEY='forma-gps-pending-v21';
function loadPendingGpsSessions(){
  try{
    const raw=localStorage.getItem(GPS_PENDING_STORAGE_KEY);
    const list=raw?JSON.parse(raw):[];
    return Array.isArray(list)?list:[];
  }catch{return [];}
}
function persistPendingGpsSessions(list=[]){
  if(list.length)localStorage.setItem(GPS_PENDING_STORAGE_KEY,JSON.stringify(list));
  else localStorage.removeItem(GPS_PENDING_STORAGE_KEY);
}
function queuePendingGpsSession(payload){
  const list=loadPendingGpsSessions();
  const id=payload?.draftId||payload?.id;
  const filtered=id?list.filter(x=>(x?.draftId||x?.id)!==id):list;
  persistPendingGpsSessions([...filtered,payload]);
}
function removePendingGpsSession(id){
  if(!id)return;
  persistPendingGpsSessions(loadPendingGpsSessions().filter(x=>(x?.draftId||x?.id)!==id));
}
function routePlot(points=[],width=100,height=60,pad=5){
  if(!points.length)return [];
  const avgLat=points.reduce((s,p)=>s+Number(p.lat||0),0)/points.length,cos=Math.cos(avgLat*Math.PI/180)||1;
  const raw=points.map(p=>({x:Number(p.lng||0)*cos,y:Number(p.lat||0)})),xs=raw.map(p=>p.x),ys=raw.map(p=>p.y);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),dx=Math.max(maxX-minX,1e-7),dy=Math.max(maxY-minY,1e-7);
  const scale=Math.min((width-pad*2)/dx,(height-pad*2)/dy),usedW=dx*scale,usedH=dy*scale,ox=(width-usedW)/2,oy=(height-usedH)/2;
  return raw.map((p,i)=>({x:ox+(p.x-minX)*scale,y:height-(oy+(p.y-minY)*scale),segment:points[i]?.segment||'walk',breakBefore:points[i]?.breakBefore===true}));
}
function formatDuration(seconds){
  const total=Math.max(0,Math.round(Number(seconds)||0)),h=Math.floor(total/3600),m=Math.floor((total%3600)/60),s=total%60;
  return h?`${h} ч ${String(m).padStart(2,'0')} мин`:`${m} мин ${String(s).padStart(2,'0')} сек`;
}
function downloadRoutePng(data,type,dateKey){
  const points=data.routePoints||data.points||[];if(points.length<2)return;
  const mode=activityMeta(type)||{label:'Маршрут'},canvas=document.createElement('canvas');canvas.width=1200;canvas.height=675;
  const ctx=canvas.getContext('2d'),themes={bike:['#171f2c','#f2aa45','#ffd68a'],run:['#1d1825','#ec7566','#ffc0aa'],hike:['#13221d','#63d3a1','#bcebcf']},[bg,line,accent]=themes[type]||themes.bike;
  ctx.fillStyle=bg;ctx.fillRect(0,0,canvas.width,canvas.height);
  const g=ctx.createRadialGradient(920,90,20,920,90,520);g.addColorStop(0,line+'44');g.addColorStop(1,'#00000000');ctx.fillStyle=g;ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#f6f4f2';ctx.font='700 48px system-ui,sans-serif';ctx.fillText(`Форма · ${mode.label}`,58,72);
  ctx.fillStyle='#9aa8b5';ctx.font='26px system-ui,sans-serif';ctx.fillText(formatDate(dateKey,{day:'numeric',month:'long',year:'numeric'}),58,112);
  const plot=routePlot(points,720,400,28);
  if(plot.length){ctx.save();ctx.translate(50,170);ctx.lineWidth=10;ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle=line;ctx.beginPath();ctx.moveTo(plot[0].x,plot[0].y);plot.slice(1).forEach(p=>ctx.lineTo(p.x,p.y));ctx.stroke();ctx.fillStyle='#72e6a9';ctx.beginPath();ctx.arc(plot[0].x,plot[0].y,13,0,Math.PI*2);ctx.fill();const last=plot[plot.length-1];ctx.fillStyle=accent;ctx.beginPath();ctx.arc(last.x,last.y,13,0,Math.PI*2);ctx.fill();ctx.restore();}
  const distance=Number(data.distance)||0,avg=Number(data.avgSpeed??data.avg_speed)||0,max=Number(data.maxSpeed??data.max_speed)||0,total=Number(data.totalSeconds??data.duration)||0,moving=Number(data.movingSeconds??data.movingDuration??data.moving_duration)||0;
  const metrics=[['Дистанция',`${distance.toFixed(1)} км`],['Общее время',formatDuration(total)],['В движении',formatDuration(moving)],['Средняя скорость',`${avg.toFixed(1)} км/ч`],['Максимальная скорость',`${max.toFixed(1)} км/ч`]];
  let y=205;metrics.forEach(([label,value])=>{ctx.fillStyle='#8f9ca8';ctx.font='22px system-ui,sans-serif';ctx.fillText(label,820,y);ctx.fillStyle='#ffffff';ctx.font='700 32px system-ui,sans-serif';ctx.fillText(value,820,y+36);y+=90;});
  canvas.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`forma-${type}-${dateKey}.png`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1200);},'image/png');
}
let formaAudioContext=null;
function ensureAudioContext(){
  try{if(!formaAudioContext)formaAudioContext=new (window.AudioContext||window.webkitAudioContext)();if(formaAudioContext.state==='suspended')formaAudioContext.resume().catch(()=>{});return formaAudioContext;}catch{return null;}
}
function playTone(freq=880,duration=.1,volume=.08,type='sine',delay=0){
  const ctx=ensureAudioContext();if(!ctx)return;const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+delay;o.type=type;o.frequency.value=freq;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(.001,volume),t+.006);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+duration+.03);
}
function playMetalStrike(delay=0,strong=false){
  const ctx=ensureAudioContext();if(!ctx)return;
  const base=strong?410:445,partials=[1,1.37,1.91,2.72,3.66,5.12];
  partials.forEach((p,i)=>playTone(base*p,strong?1.25:.9,(strong?.23:.18)/(1+i*.46),i%2?'triangle':'sine',delay));
  const length=Math.floor(ctx.sampleRate*(strong?.22:.14)),buffer=ctx.createBuffer(1,length,ctx.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<length;i++)data[i]=(Math.random()*2-1)*Math.exp(-i/(ctx.sampleRate*.025));
  const src=ctx.createBufferSource(),gain=ctx.createGain(),t=ctx.currentTime+delay;src.buffer=buffer;gain.gain.setValueAtTime(strong?.24:.18,t);gain.gain.exponentialRampToValueAtTime(.0001,t+(strong?.32:.22));src.connect(gain);gain.connect(ctx.destination);src.start(t);
}
function playRoundGong(){playMetalStrike(0,false);navigator.vibrate?.([65,35,95]);}
function playFinalGong(){playMetalStrike(0,true);playMetalStrike(.62,true);playMetalStrike(1.24,true);navigator.vibrate?.([110,70,110,70,150]);}
function playCoinEffect(){
  ensureAudioContext();const notes=[[1750,0],[2400,.055],[1380,.13],[2050,.19],[2850,.29],[1580,.38],[2320,.5]];
  notes.forEach(([f,d],i)=>{playTone(f,.22,.16,'triangle',d);playTone(f*1.52,.14,.075,'sine',d+.012);});
  navigator.vibrate?.([24,25,42]);
}
function playBonusHookahEffect(){
  ensureAudioContext();[[660,0],[880,.12],[1100,.24],[1320,.4]].forEach(([f,d])=>{playTone(f,.42,.15,'sine',d);playTone(f*2,.25,.055,'triangle',d+.015);});navigator.vibrate?.([35,35,70,40,90]);
}
async function requestDeviceNotificationPermission(){
  try{if(Capacitor.isNativePlatform()){const res=await LocalNotifications.requestPermissions();return res?.display==='granted';}if('Notification' in window){return (await Notification.requestPermission())==='granted';}}catch(err){console.warn('Forma notification permission',err);}return false;
}
async function showDeviceNotification(title,body,id=Date.now(),kind='feed'){
  try{if(Capacitor.isNativePlatform()){const perm=await LocalNotifications.checkPermissions();if(perm?.display!=='granted')return;await LocalNotifications.schedule({notifications:[{id:Math.abs(Number(id)||Date.now())%2147483000,title,body,extra:{kind},schedule:{at:new Date(Date.now()+120)}}]});}else if('Notification' in window&&Notification.permission==='granted'){new Notification(title,{body,icon:import.meta.env.BASE_URL+'icons/forma-192.png'});}}catch(err){console.warn('Forma device notification failed',err);}
}
function feedCategory(type){return type==='new_user'?'new_user':(type==='gps_started'||type==='gps_finished'?'gps':'activity');}
function feedEventCopy(event){
  const name=event.actor_name||'Участник',p=event.payload||{},meta=activityMeta(event.activity_type),label=meta?.label||event.activity_type||'активность';
  if(event.event_type==='new_user')return {title:'Новый участник',body:'К Forma присоединился '+name};
  if(event.event_type==='gps_started')return {title:name+' начал тренировку',body:label+' · GPS-запись началась'};
  if(event.event_type==='gps_finished'){const km=Number(p.distance||0),extra=km?' · '+km.toFixed(1)+' км':'';return {title:name+' завершил тренировку',body:(event.title||label)+extra};}
  const km=Number(p.distance||0),days=Number(p.hike_days||0),extra=km?' · '+km.toFixed(1)+' км':(days?' · '+days+' дн.':'');return {title:name,body:(event.title||label)+extra};
}
function routeMetrics(data,type){
  const distance=Number(data.distance)||0,total=Number(data.totalSeconds??data.duration)||0,moving=Number(data.movingSeconds??data.movingDuration??data.moving_duration)||0,stops=Number(data.stopCount??data.stop_count)||0,stopSeconds=Number(data.stopSeconds??data.stopDuration??data.stop_duration)||0,transport=Number(data.transportDistance??data.transport_distance)||0,walking=Number(data.walkingDistance??data.walking_distance)||0,avg=Number(data.avgSpeed??data.avg_speed)||0,max=Number(data.maxSpeed??data.max_speed)||0,elevGain=Number(data.elevationGain??data.elevation_gain)||0,elevMin=(data.elevationMin??data.elevation_min),elevMax=(data.elevationMax??data.elevation_max);
  if(type==='flaneuring'){
    const rows=[['Общее время',formatDuration(total)],['Весь маршрут',distance.toFixed(1)+' км'],['Пешком',walking.toFixed(1)+' км'],['Транспорт',transport.toFixed(1)+' км']];
    if(elevMin!=null&&elevMax!=null)rows.push(['Высоты',Math.round(Number(elevMin))+'–'+Math.round(Number(elevMax))+' м']);
    if(elevGain>0)rows.push(['Набор высоты','+'+Math.round(elevGain)+' м']);
    return rows;
  }
  if(type==='hike'){
    const rows=[['Пешком',distance.toFixed(1)+' км'],['Общее время',formatDuration(total)]];
    if(transport>0)rows.push(['Транспорт',transport.toFixed(1)+' км']);
    return rows;
  }
  const rows=[['Дистанция',distance.toFixed(1)+' км'],['Общее время',formatDuration(total)]];
  if(type==='bike'||type==='run'||type==='moto'){
    rows.push(['В движении',formatDuration(moving)]);
    rows.push([type==='moto'?'Отдых':'Остановки',stops+' · '+formatDuration(stopSeconds)]);
  }
  rows.push(['Средняя скорость',avg.toFixed(1)+' км/ч'],['Максимальная скорость',max.toFixed(1)+' км/ч']);
  return rows;
}
function drawRoutePoster(data,type,dateKey,transparent=false){
  const points=data.routePoints||data.points||[];if(points.length<2)return null;const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1920;const ctx=canvas.getContext('2d'),meta=activityMeta(type)||{label:'Маршрут'},themes={bike:['#111a26','#f2aa45','#ffd68a'],run:['#21171e','#ec7566','#ffc0aa'],hike:['#102019','#63d3a1','#bcebcf'],moto:['#17181c','#f0b34e','#f8dc9a'],flaneuring:['#101d26','#62c9d9','#b9eff3']},theme=themes[type]||themes.bike,bg=theme[0],line=theme[1],accent=theme[2];
  if(!transparent){ctx.fillStyle=bg;ctx.fillRect(0,0,1080,1920);const g=ctx.createRadialGradient(820,180,20,820,180,760);g.addColorStop(0,line+'55');g.addColorStop(1,'#00000000');ctx.fillStyle=g;ctx.fillRect(0,0,1080,1920);}ctx.textBaseline='alphabetic';ctx.shadowColor=transparent?'rgba(0,0,0,.8)':'transparent';ctx.shadowBlur=transparent?14:0;ctx.fillStyle='#fff';ctx.font='800 58px system-ui,sans-serif';ctx.fillText('Форма · '+meta.label,70,105);ctx.fillStyle=transparent?'#fff':'#aab5c0';ctx.font='32px system-ui,sans-serif';ctx.fillText(formatDate(dateKey,{day:'numeric',month:'long',year:'numeric'}),70,155);
  const plot=routePlot(points,930,920,55);if(plot.length){ctx.save();ctx.translate(75,230);ctx.lineWidth=14;ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle=line;for(let i=1;i<plot.length;i++){if(plot[i].breakBefore)continue;ctx.setLineDash(plot[i].segment==='transport'?[28,20]:[]);ctx.beginPath();ctx.moveTo(plot[i-1].x,plot[i-1].y);ctx.lineTo(plot[i].x,plot[i].y);ctx.stroke();}ctx.setLineDash([]);ctx.fillStyle='#65e6a8';ctx.beginPath();ctx.arc(plot[0].x,plot[0].y,17,0,Math.PI*2);ctx.fill();const last=plot[plot.length-1];ctx.fillStyle=accent;ctx.beginPath();ctx.arc(last.x,last.y,17,0,Math.PI*2);ctx.fill();ctx.restore();}
  const metrics=routeMetrics(data,type),cellH=160,startY=1235;metrics.forEach(([label,value],i)=>{const col=i%2,row=Math.floor(i/2),x=70+col*500,y=startY+row*cellH;if(!transparent){ctx.fillStyle='rgba(255,255,255,.055)';ctx.beginPath();ctx.roundRect(x,y,440,130,24);ctx.fill();}ctx.fillStyle=transparent?'rgba(255,255,255,.9)':'#95a4b2';ctx.font='28px system-ui,sans-serif';ctx.fillText(label,x+22,y+40);ctx.fillStyle='#fff';ctx.font='800 40px system-ui,sans-serif';ctx.fillText(value,x+22,y+92);});return canvas;
}
function blobToBase64(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});}
async function saveCanvasPng(canvas,filename){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('PNG не создан');
  if(Capacitor.isNativePlatform()){const data=await blobToBase64(blob);let file;try{file=await Filesystem.writeFile({path:filename,data,directory:Directory.Documents,recursive:true});}catch(err){console.warn('Forma Documents PNG fallback',err);file=await Filesystem.writeFile({path:filename,data,directory:Directory.Cache});}try{await Share.share({title:'Forma · маршрут',url:file.uri,dialogTitle:'Сохранить или отправить PNG'});}catch(err){console.warn('Forma PNG share',err);}return 'PNG готов';}
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1600);return 'PNG скачан';
}
async function exportRoutePng(data,type,dateKey,transparent=false){const canvas=drawRoutePoster(data,type,dateKey,transparent);if(!canvas)throw new Error('Для экспорта нужен GPS-маршрут');return saveCanvasPng(canvas,'forma-'+type+'-'+dateKey+(transparent?'-transparent':'')+'.png');}

function withDynamicNumbers(list){
  const eligible=[...list]
    .filter(isQualifyingSession)
    .sort((a,b)=>a.date.localeCompare(b.date)||String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id).localeCompare(String(b.id)));
  const map=new Map(eligible.map((s,i)=>[s.id,i+1]));
  return list.map(s=>({...s,displayNumber:map.get(s.id)||null}));
}

function seasonKey(date=new Date()){
  const m=date.getMonth()+1;
  if(m===12||m<=2)return 'winter';
  if(m<=5)return 'spring';
  if(m<=8)return 'summer';
  return 'autumn';
}

function seasonMeta(date=new Date()){
  const m=date.getMonth()+1;
  let start,name;
  if(m===12){start=new Date(date.getFullYear(),11,1,12);name='зима';}
  else if(m<=2){start=new Date(date.getFullYear()-1,11,1,12);name='зима';}
  else if(m<=5){start=new Date(date.getFullYear(),2,1,12);name='весна';}
  else if(m<=8){start=new Date(date.getFullYear(),5,1,12);name='лето';}
  else {start=new Date(date.getFullYear(),8,1,12);name='осень';}
  const end=addDays(addMonths(start,3),-1);
  const day=daysBetween(localDateKey(start),localDateKey(date))+1;
  const total=daysBetween(localDateKey(start),localDateKey(end))+1;
  const previousStart=addMonths(start,-3);
  const pm=previousStart.getMonth()+1;
  const previousName=pm===12?'зима':pm===3?'весна':pm===6?'лето':'осень';
  return {name,start:localDateKey(start),end:localDateKey(end),day,total,previousName};
}

const HOOKAH_PHASE_50=[2,2,1,2,2,2,1,2,2,2,2,2,2,1];
const HOOKAH_PHASE_40=[2,1,2,1,2,1,1,2,1,2,1,2,1,1];
function hookahDayPlan(dateKey,programStartOn){
  if(!programStartOn||dateKey<programStartOn)return {phase:60,slots:2,slotValue:500,label:'Базовый режим'};
  const d=daysBetween(programStartOn,dateKey);
  if(d<14)return {phase:50,slots:HOOKAH_PHASE_50[Math.max(0,d)%14],slotValue:500,label:'50 / месяц'};
  if(d<28)return {phase:40,slots:HOOKAH_PHASE_40[(d-14)%14],slotValue:500,label:'40 / месяц'};
  const cycle=(d-28)%30;
  return {phase:30,slots:1,slotValue:cycle%3===2?666:667,label:'30 / месяц'};
}
function ordinaryHookahEvents(events=[]){return events.filter(h=>!h.isBonus);}
function hookahCountForDate(events,key){return ordinaryHookahEvents(events).filter(h=>h.event_date===key).length;}
function hookahEarningForDay(events,key,programStartOn){
  const plan=hookahDayPlan(key,programStartOn),used=Math.min(hookahCountForDate(events,key),plan.slots);
  return Math.max(0,plan.slots-used)*plan.slotValue;
}
function hookahBonusState(events=[],todayKey=localDateKey()){
  const date=dateFromKey(todayKey);
  if(date.getDay()!==0)return {eligible:false,used:false,weekCount:0};
  const monday=localDateKey(addDays(date,-6)),saturday=localDateKey(addDays(date,-1));
  const weekCount=ordinaryHookahEvents(events).filter(h=>h.event_date>=monday&&h.event_date<=saturday).length;
  const used=events.some(h=>h.event_date===todayKey&&h.isBonus);
  return {eligible:weekCount<=2&&!used,used,weekCount};
}

function scoreHint(sessions,dailySteps=[],expeditionDays=[]){
  const preview=displayedStreakState(sessions,dailySteps,expeditionDays);
  if(preview.provisional)return 'Серия: '+preview.day+' из 6 · ждёт синхронизации';
  const state=streakState(sessions,dailySteps,expeditionDays);
  if(state.isRecovery)return 'Серия закрыта · сегодня восстановление';
  const dates=ratingActiveDates(sessions,dailySteps,expeditionDays);if(!dates.length)return 'Первый активный день даст +5 баллов';
  const latest=dates[dates.length-1],gap=daysBetween(latest,localDateKey());
  if(gap===0&&state.day)return 'Серия: день '+state.day+' из 6 · сегодня уже в зачёте';
  if(gap<=1){const next=Math.min(6,(state.day||0)+1),bonus=Math.max(0,next-1);return bonus?'Сегодня: +5 +'+bonus+' за серию':'Сегодня начинается новая серия: +5';}
  return 'Серия прервана · новый активный день даст +5';
}

function sessionValue(s){
  if(s.type==='bike'||s.type==='run'||s.type==='moto'||s.type==='flaneuring')return s.distance?`${Number(s.distance).toLocaleString('ru-RU')} км`:'Без километража';
  if(s.type==='walk')return s.steps?`${Number(s.steps).toLocaleString('ru-RU')} шагов`:'Без шагов';
  if(s.type==='workout')return s.workoutText?'Описание':'Воркаут';
  if(s.type==='combat')return s.combatType||'Единоборства';
  if(s.type==='hike'){const km=Number(s.distance||s.hikeDistance||0),days=Math.max(Number(s.hikeDays)||1,1);return km?`${km.toLocaleString('ru-RU')} км`:`${days} дн.`;}
  if(s.type==='gym')return GYM_GROUPS.find(g=>g.id===s.gymGroup)?.label||'Тренажёрка';
  if(s.type==='crossfit')return s.duration?formatDuration(s.duration):'CrossFit';
  return '';
}

function ActivityGlyph({type,className=''}) {
  if(type==='outdoor') return <svg className={'activity-svg route-activity-icon '+className} viewBox="0 0 64 64" aria-hidden="true"><circle cx="11" cy="49" r="5"/><circle cx="53" cy="15" r="5"/><path d="M16 47c12-2 8-18 21-20 8-1 8-9 11-10"/><path d="m43 14 5 3-3 5"/></svg>;
  if(type==='run') return <span className={className}>🏃</span>;
  if(type==='bike') return <svg className={`activity-svg ${className}`} viewBox="0 0 64 64" aria-hidden="true"><circle cx="16" cy="43" r="10"/><circle cx="49" cy="43" r="10"/><path d="M16 43 27 24l10 19H16Zm11-19h11l11 19M25 18h9m4 6 6-7h6m-1 0 5 2"/></svg>;
  if(type==='workout') return <svg className={`activity-svg ${className}`} viewBox="0 0 64 64" aria-hidden="true"><path d="M10 12v42M54 12v42M10 16h44"/><circle cx="32" cy="25" r="5"/><path d="M32 30v15M32 33 21 22M32 33l11-11M32 45l-8 9M32 45l8 9"/></svg>;
  if(type==='steps') return <span className={className}>👣</span>;
  if(type==='hike') return <svg className={`activity-svg ${className}`} viewBox="0 0 64 64" aria-hidden="true"><path d="M5 51 23 23l9 14 8-12 19 26H5Z"/><path d="m18 31 5-8 5 8m8 2 4-8 5 7"/><path d="M12 51h40"/></svg>;
  if(type==='moto') return <span className={className}>🏍️</span>;
  if(type==='flaneuring') return <span className={className}>🧭</span>;
  if(type==='crossfit') return <span className={className}>⚡</span>;
  const meta=activityMeta(type);
  return <span className={className}>{meta?.icon||'•'}</span>;
}

function Brand({compact=false}){
  return <BrandWordmark className={compact?'home-wordmark':'auth-wordmark'}/>;
}

function SplashScreen({progress=8,stage='Запуск приложения'}){
  const value=Math.max(0,Math.min(100,Math.round(Number(progress)||0)));
  return <main className="splash-screen splash-v18">
    <div className="splash-v18-art"><img className="splash-v18-image" src={`${import.meta.env.BASE_URL}icons/splash-art.jpg`} alt=""/></div>
    <div className="splash-v18-overlay"/>
    <header className="splash-current-brand"><img src={`${import.meta.env.BASE_URL}icons/forma-192.png`} alt="FORMA"/><p>Стань человеком, которым обещал себе стать.</p></header>
    <div className="splash-v18-progress">
      <div className="splash-v18-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={value}><i style={{width:value+'%'}}/></div>
      <strong>{stage}</strong>
    </div>
  </main>;
}

function isPasswordRecoveryUrl(){
  if(typeof window==='undefined')return false;
  const raw=(window.location.hash||'')+'&'+(window.location.search||'');
  return /(?:^|[&#?])type=recovery(?:&|$)/.test(raw);
}
function clearPasswordRecoveryUrl(){
  if(typeof window==='undefined')return;
  const url=new URL(window.location.href);
  url.hash='';
  ['type','code','token_hash','access_token','refresh_token','expires_in','expires_at'].forEach(key=>url.searchParams.delete(key));
  window.history.replaceState(window.history.state||{},'',url.pathname+(url.search||''));
}

function AuthScreen({initialNotice=''}) {
  const [loginEmail,setLoginEmail]=useState('');
  const [loginPassword,setLoginPassword]=useState('');
  const [registerOpen,setRegisterOpen]=useState(false);
  const [forgotOpen,setForgotOpen]=useState(false);
  const [recoveryEmail,setRecoveryEmail]=useState('');
  const [recoverySent,setRecoverySent]=useState(false);
  const [pendingEmail,setPendingEmail]=useState('');
  const [name,setName]=useState('');
  const [registerEmail,setRegisterEmail]=useState('');
  const [registerPassword,setRegisterPassword]=useState('');
  const [message,setMessage]=useState(initialNotice);
  const [busy,setBusy]=useState('');

  async function login(e){
    e.preventDefault();
    const email=loginEmail.trim();
    setBusy('login');setMessage('');
    try{
      const {error}=await supabase.auth.signInWithPassword({email,password:loginPassword});
      if(error){
        const text=String(error.message||'');
        if(/email.*confirm|confirm.*email/i.test(text)){
          setPendingEmail(email);
          setRegisterOpen(false);
          throw new Error('Почта ещё не подтверждена. Откройте письмо от Forma или отправьте его повторно.');
        }
        throw error;
      }
    }catch(err){setMessage(err.message||'Не получилось войти. Проверьте e-mail и пароль.');}
    finally{setBusy('');}
  }

  async function requestPasswordReset(e){
    e?.preventDefault?.();
    const email=recoveryEmail.trim();
    if(!email){setMessage('Укажите e-mail, с которым регистрировались в Forma.');return;}
    setBusy('recovery');setMessage('');
    try{
      const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:AUTH_RECOVERY_REDIRECT_URL});
      if(error)throw error;
      setRecoverySent(true);
      setMessage('');
    }catch(err){
      console.warn('Forma password reset request failed',err);
      setMessage('Не получилось отправить письмо для восстановления. Проверьте e-mail и попробуйте ещё раз.');
    }finally{setBusy('');}
  }

  async function resendSignup(){
    const email=(pendingEmail||registerEmail).trim();
    if(!email)return;
    setBusy('resend');setMessage('');
    try{
      const {error}=await supabase.auth.resend({type:'signup',email,options:{emailRedirectTo:AUTH_RECOVERY_REDIRECT_URL}});
      if(error)throw error;
      setMessage('Новое письмо отправлено. Откройте самое свежее письмо от Forma; старые ссылки могут уже не работать.');
    }catch(err){
      console.warn('Forma signup resend failed',err);
      setMessage('Не получилось отправить письмо повторно. Подождите минуту и попробуйте ещё раз.');
    }finally{setBusy('');}
  }

  async function register(e){
    e.preventDefault();
    setBusy('register');setMessage('');
    try{
      if(!name.trim())throw new Error('Укажите имя.');
      const email=registerEmail.trim();
      const {data,error}=await supabase.auth.signUp({
        email,
        password:registerPassword,
        options:{data:{name:name.trim(),app_name:'Форма'},emailRedirectTo:AUTH_RECOVERY_REDIRECT_URL}
      });
      if(error)throw error;
      if(!data.session){
        setPendingEmail(email);
        setRegisterOpen(false);
        setMessage('');
      }
    }catch(err){setMessage(err.message||'Не получилось зарегистрироваться.');}
    finally{setBusy('');}
  }

  function openRecovery(){
    setRegisterOpen(false);setPendingEmail('');
    setForgotOpen(true);setRecoverySent(false);
    setRecoveryEmail(loginEmail.trim());
    setMessage('');
  }

  function backToLogin(){
    setForgotOpen(false);setRecoverySent(false);setPendingEmail('');
    setMessage('');
  }

  if(pendingEmail){
    return <main className={`onboarding dark-screen auth-screen season-${seasonKey()}`}>
      <Brand/>
      <p className="brand-subtitle season-brand-label">Регистрация</p>
      <section className="glass-card auth-state-card auth-email-state">
        <span className="auth-state-icon">✉</span>
        <h1>Проверьте почту</h1>
        <p>Мы отправили письмо подтверждения на <strong>{pendingEmail}</strong>.</p>
        <ol>
          <li>Откройте письмо от Forma.</li>
          <li>Нажмите кнопку подтверждения.</li>
          <li>После подтверждения вернитесь в приложение — вход сохранится на этом устройстве.</li>
        </ol>
        <small>Если письма нет несколько минут, проверьте «Спам» и нажмите «Отправить ещё раз».</small>
        <button className="gradient-button" type="button" onClick={resendSignup} disabled={busy==='resend'}>{busy==='resend'?'Отправляем…':'Отправить письмо ещё раз'}</button>
        <button className="auth-secondary-button" type="button" onClick={backToLogin}>Вернуться ко входу</button>
      </section>
      {message&&<p className="auth-message auth-global-message">{message}</p>}
      <p className="build-version">Версия {APP_VERSION}</p><p><PrivacyPolicyLink/></p>
    </main>;
  }

  if(forgotOpen&&recoverySent){
    return <main className={`onboarding dark-screen auth-screen season-${seasonKey()}`}>
      <Brand/>
      <p className="brand-subtitle season-brand-label">Восстановление доступа</p>
      <section className="glass-card auth-state-card auth-email-state">
        <span className="auth-state-icon">↗</span>
        <h1>Письмо отправлено</h1>
        <p>Ссылка для смены пароля отправлена на <strong>{recoveryEmail.trim()}</strong>.</p>
        <ol>
          <li>Откройте самое свежее письмо от Forma.</li>
          <li>Нажмите ссылку один раз.</li>
          <li>На открывшемся экране задайте новый пароль.</li>
        </ol>
        <small>Ссылка одноразовая. Если уже открывали её и видите ошибку — запросите новую.</small>
        <button className="gradient-button" type="button" onClick={requestPasswordReset} disabled={busy==='recovery'}>{busy==='recovery'?'Отправляем…':'Отправить новую ссылку'}</button>
        <button className="auth-secondary-button" type="button" onClick={backToLogin}>Вернуться ко входу</button>
      </section>
      {message&&<p className="auth-message auth-global-message">{message}</p>}
      <p className="build-version">Версия {APP_VERSION}</p><p><PrivacyPolicyLink/></p>
    </main>;
  }

  return <main className={`onboarding dark-screen auth-screen season-${seasonKey()}`}>
    <Brand/>
    <p className="brand-subtitle season-brand-label">Сезон {seasonMeta().name.toUpperCase()}</p>
    <h1>{forgotOpen?'Восстановление доступа':'Вход'}</h1>
    <p className="soft-text">{forgotOpen?'Укажите почту аккаунта. Мы отправим ссылку для установки нового пароля.':'Forma запоминает вход на этом устройстве. Повторно вводить пароль нужно только после выхода, переустановки или очистки данных приложения.'}</p>

    {!forgotOpen&&<form className="glass-card onboarding-form login-form" onSubmit={login}>
      <label className="dark-field"><span>E-mail</span><input type="email" value={loginEmail} onChange={e=>setLoginEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required/></label>
      <label className="dark-field"><span>Пароль</span><input type="password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} placeholder="Пароль" autoComplete="current-password" required/></label>
      <button className="gradient-button" disabled={busy==='login'}>{busy==='login'?'Входим…':'Войти'}</button>
      <button type="button" className="forgot-password-link" onClick={openRecovery}>Забыли пароль?</button>
    </form>}

    {forgotOpen&&<form className="glass-card onboarding-form recovery-request-form" onSubmit={requestPasswordReset}>
      <label className="dark-field"><span>E-mail</span><input type="email" value={recoveryEmail} onChange={e=>setRecoveryEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required/></label>
      <button className="gradient-button" disabled={busy==='recovery'}>{busy==='recovery'?'Отправляем…':'Отправить ссылку'}</button>
      <button type="button" className="auth-secondary-button" onClick={backToLogin}>Вернуться ко входу</button>
    </form>}

    {!forgotOpen&&<div className="register-entry">
      <span>Впервые в «Форме»?</span>
      <button onClick={()=>{setRegisterOpen(v=>!v);setMessage('');}}>{registerOpen?'Свернуть регистрацию':'Регистрация'}</button>
    </div>}

    {!forgotOpen&&registerOpen&&<form className="glass-card onboarding-form register-form" onSubmit={register}>
      <div className="registration-explainer"><strong>После регистрации нужно подтвердить почту.</strong><span>Мы отправим письмо и покажем на экране, что делать дальше.</span></div>
      <label className="dark-field"><span>Имя</span><input value={name} onChange={e=>setName(e.target.value)} placeholder="Имя в рейтинге" required/></label>
      <label className="dark-field"><span>E-mail</span><input type="email" value={registerEmail} onChange={e=>setRegisterEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required/></label>
      <label className="dark-field"><span>Пароль</span><input type="password" value={registerPassword} onChange={e=>setRegisterPassword(e.target.value)} placeholder="Минимум 6 символов" minLength={6} autoComplete="new-password" required/></label>
      <button className="gradient-button" disabled={busy==='register'}>{busy==='register'?'Создаём аккаунт…':'Создать аккаунт'}</button>
    </form>}

    {message&&<p className="auth-message auth-global-message">{message}</p>}
    <p className="build-version">Версия {APP_VERSION}</p><p><PrivacyPolicyLink/></p>
    <p style={{fontSize:11}}><a href="https://platform.fatsecret.com">Powered by fatsecret Platform API</a></p>
  </main>;
}

function PasswordRecoveryScreen({session,onComplete,onExpired}){
  const [password,setPassword]=useState('');
  const [repeatPassword,setRepeatPassword]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');

  async function savePassword(e){
    e.preventDefault();
    if(!session?.user){setMessage('Ссылка восстановления недействительна или уже истекла. Запросите новую.');return;}
    if(password.length<6){setMessage('Новый пароль должен содержать минимум 6 символов.');return;}
    if(password!==repeatPassword){setMessage('Пароли не совпадают.');return;}
    setBusy(true);setMessage('');
    try{
      const {error}=await supabase.auth.updateUser({password});
      if(error)throw error;
      clearPasswordRecoveryUrl();
      try{await disableAdminWebPush();}catch{}
      await supabase.auth.signOut();
      onComplete('Пароль изменён. Теперь войдите в Forma с новым паролем.');
    }catch(err){
      console.warn('Forma password update failed',err);
      setMessage('Не получилось изменить пароль. Возможно, ссылка устарела — запросите новую.');
    }finally{setBusy(false);}
  }

  if(!session?.user){
    return <main className={`onboarding dark-screen auth-screen recovery-screen season-${seasonKey()}`}>
      <Brand/>
      <p className="brand-subtitle season-brand-label">Восстановление доступа</p>
      <h1>Ссылка устарела</h1>
      <p className="soft-text">Эта ссылка уже использована или срок её действия истёк. Запросите новое письмо на экране входа.</p>
      <div className="glass-card onboarding-form">
        <button className="gradient-button" onClick={()=>{clearPasswordRecoveryUrl();onExpired();}}>Запросить новую ссылку</button>
      </div>
    </main>;
  }

  return <main className={`onboarding dark-screen auth-screen recovery-screen season-${seasonKey()}`}>
    <Brand/>
    <p className="brand-subtitle season-brand-label">Восстановление доступа</p>
    <h1>Новый пароль</h1>
    <p className="soft-text">Придумайте новый пароль для аккаунта {session.user.email||'Forma'}.</p>
    <form className="glass-card onboarding-form recovery-password-form" onSubmit={savePassword}>
      <label className="dark-field"><span>Новый пароль</span><input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={6} autoComplete="new-password" placeholder="Минимум 6 символов" required/></label>
      <label className="dark-field"><span>Повторите пароль</span><input type="password" value={repeatPassword} onChange={e=>setRepeatPassword(e.target.value)} minLength={6} autoComplete="new-password" placeholder="Ещё раз" required/></label>
      <button className="gradient-button" disabled={busy}>{busy?'Сохраняем…':'Сохранить новый пароль'}</button>
    </form>
    {message&&<p className="auth-message auth-global-message">{message}</p>}
  </main>;
}

function resetWebPageScroll(){
  const page=document.querySelector('#root > main, #root > .web-shell > main');
  if(page)page.scrollTop=0;
  window.scrollTo(0,0);
}

export default function App(){
  const desktop=useDesktopViewport(!Capacitor.isNativePlatform());
  const [authSession,setAuthSession]=useState(()=>isPasswordRecoveryUrl()?null:readStoredSession(localStorage));
  const authRef=useRef(authSession);
  const [readyUser,setReadyUser]=useState(null);
  const [networkStatus,setNetworkStatus]=useState('checking');
  const [pendingCount,setPendingCount]=useState(0);
  const [syncProblem,setSyncProblem]=useState('');
  const failedOutboxOwner=useRef(null);
  const workoutRetry=useMemo(()=>createWorkoutRetryGate(),[]);
  const queueBusy=useRef(false),refreshStatusSequence=useRef(0);
  const sessionRevisionRef=useRef(null);
  const syncManager=useMemo(()=>createSyncManager({isOnline:()=>navigator.onLine!==false}),[]);
  const readApi=useMemo(()=>createReadApi(supabase),[]);
  const userId=authSession?.user.id;
  const [favoriteState,setFavoriteState]=useState(null);
  const favoriteIds=favoriteState?.userId===userId&&favoriteState ? favoriteState.ids : favoriteActivities(userId,localStorage);
  const program=useForma100(userId);
  const programToday=todayMoscow();
  const programDay=program.baseline?forma100Day(program.baseline.measured_on,programToday):null;

  function toggleFavorite(id){
    if(!userId)return;
    const ids=favoriteIds.includes(id)?favoriteIds.filter(value=>value!==id):[...favoriteIds,id];
    try{localStorage.setItem('forma:favorites:'+userId,JSON.stringify(ids));}catch{/* The current session can still use its selections. */}
    setFavoriteState({userId,ids});
  }

  const [passwordRecovery,setPasswordRecovery]=useState(()=>isPasswordRecoveryUrl());
  const appUpdate=useAppUpdate(passwordRecovery||STORE_BUILD?null:userId,{onNewRelease:manifest=>void (async()=>{
    // In-app update notices are always visible; system notifications respect
    // the existing notification preference and Android permission.
    try{
      const {data,error}=await supabase.from('notification_settings').select('push_enabled').eq('user_id',userId).maybeSingle();
      if(error||data?.push_enabled===false||authRef.current?.user?.id!==userId)return;
      await showDeviceNotification('Новая версия FORMA '+manifest.versionName,'Открой ленту и нажми «Скачать обновление».',200000000+manifest.versionCode%100000000,'feed');
    }catch{}
  })()});
  const [authNotice,setAuthNotice]=useState('');
  const [profile,setProfile]=useState(null);
  const [members,setMembers]=useState([]);
  const [membersKnown,setMembersKnown]=useState(false);
  const [previousTop5,setPreviousTop5]=useState([]);
  const [sessions,setSessions]=useState([]);
  const [schedule,setSchedule]=useState({});
  const [gymTemplates,setGymTemplates]=useState({});
  const [gymTemplateChange,setGymTemplateChange]=useState(null);
  const [gymTemplateSaving,setGymTemplateSaving]=useState(false);
  const [gymTemplateError,setGymTemplateError]=useState('');
  const gymTemplateBusy=useRef(false);
  const [dailySteps,setDailySteps]=useState([]);
  const [pendingSteps,setPendingSteps]=useState([]);
  const [expeditionDays,setExpeditionDays]=useState([]);
  const [isBoss,setIsBoss]=useState(false);
  const [trainerOpen,setTrainerOpen]=useState(false);
  const [adminNotifications,setAdminNotifications]=useState([]);
  const [adminUnreadCount,setAdminUnreadCount]=useState(0);
  const [adminWebPushActive,setAdminWebPushActive]=useState(false);
  const adminWebPushRef=useRef(false);
  const [saveNotice,setSaveNotice]=useState('');
  const [stepsStatus,setStepsStatus]=useState('loading');
  const [stepsSyncing,setStepsSyncing]=useState(false);
  const stepsSyncLock=useRef(false);
  const flaneuringSyncLock=useRef(false);
  const gpsPendingSyncLock=useRef(false);
  const [stepsDiagnostics,setStepsDiagnostics]=useState(null);
  const [screen,setScreen]=useState('home');
  const [selectedDateKey,setSelectedDateKey]=useState(localDateKey());
  const [draftDateKey,setDraftDateKey]=useState(localDateKey());
  const [loading,setLoading]=useState(false);
  const [loadError,setLoadError]=useState('');
  const [booting,setBooting]=useState(()=>!authSession);
  const [bootProgress,setBootProgress]=useState(8);
  const [bootStage,setBootStage]=useState('Запуск приложения');
  const bootStartedAt=useRef(Date.now());

  const numberedSessions=useMemo(()=>withDynamicNumbers(sessions),[sessions]);

  useEffect(()=>{
    let active=true,authEventSeen=false;
    const setSession=next=>{
      if(!active)return;
      const oldId=authRef.current?.user?.id,newId=next?.user?.id;
      if(oldId&&oldId!==newId&&Capacitor.getPlatform()==='android')void SystemSteps.stop({userId:oldId}).catch(()=>{});
      authRef.current=next;
      diagnostics.setContext(newId||null,{...diagnosticDevice(Capacitor.getPlatform(),navigator.userAgent),version:APP_VERSION});
      syncManager.setOwner(newId||null);
      setAuthSession(next);
    };
    // Slow or retryable auth is not logout. Local session is only for local UI.
    const timer=setTimeout(()=>{if(active)setBooting(false);},1500);
    getSharedSession().then(({data,error})=>{
      if(!active)return;
      if(data?.session&&!authEventSeen)setSession(data.session);
      else if(!authEventSeen&&!error&&!readStoredSession(localStorage))setSession(null);
      setBooting(false);
    }).catch(()=>{if(active)setBooting(false);});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,next)=>{
      if(!active)return;
      if(event==='PASSWORD_RECOVERY'){setPasswordRecovery(true);setAuthNotice('');}
      if(next){authEventSeen=true;setSession(next);}
      else if(event==='SIGNED_OUT'){
        authEventSeen=true;
        const old=authRef.current?.user?.id;
        if(old)clearCoachCache(localStorage,old);
        setSession(null);setReadyUser(null);setScreen('home');
      }
      setBooting(false);
    });
    return ()=>{active=false;clearTimeout(timer);subscription.unsubscribe();};
  },[]);

  useLayoutEffect(()=>{
    if(Capacitor.isNativePlatform())return;
    if('scrollRestoration' in window.history)window.history.scrollRestoration='manual';
    const onPageShow=event=>{if(event.persisted)resetWebPageScroll();};
    window.addEventListener('pageshow',onPageShow);
    return ()=>window.removeEventListener('pageshow',onPageShow);
  },[]);

  useLayoutEffect(()=>{
    if(!Capacitor.isNativePlatform())resetWebPageScroll();
  },[screen,readyUser,booting,passwordRecovery]);

  useEffect(()=>{
    window.history.replaceState({...window.history.state,formaScreen:'home',formaDepth:0},'');
    setScreen('home');
    const onPop=e=>setScreen(e.state?.formaScreen||'home');
    window.addEventListener('popstate',onPop);
    return ()=>window.removeEventListener('popstate',onPop);
  },[]);

  useEffect(()=>{
    let handle;
    NativeApp.addListener('backButton',()=>{
      const depth=window.history.state?.formaDepth||0;
      if(depth>0)window.history.back();
      else NativeApp.minimizeApp().catch(()=>{});
    }).then(h=>{handle=h;}).catch(()=>{});

    return ()=>{handle?.remove?.();};
  },[]);

  useEffect(()=>{
    let handle,closed=false;
    NativeApp.addListener('appStateChange',({isActive})=>{
      if(isActive)window.dispatchEvent(new Event('forma-resume'));
    }).then(h=>{if(closed)h.remove();else handle=h;}).catch(()=>{});
    return ()=>{closed=true;handle?.remove?.();};
  },[]);

  useEffect(()=>{
    if(!authSession?.user||passwordRecovery||!Capacitor.isNativePlatform())return;
    let cancelled=false,timer=null;

    const scheduleNext=()=>{
      if(cancelled)return;
      const now=new Date(),next=nextHourly55(now);
      const delay=Math.max(1000,next.getTime()-now.getTime());
      timer=setTimeout(async()=>{
        if(cancelled)return;
        try{
          await syncSteps(false,authRef.current,{reason:next.getHours()===23?'final-23:55':'hourly'});
        }catch(err){
          console.warn('Forma hourly steps refresh failed',err);
        }finally{
          if(!cancelled)scheduleNext();
        }
      },delay);
    };

    scheduleNext();
    return()=>{cancelled=true;if(timer)clearTimeout(timer);};
  },[authSession?.user?.id,passwordRecovery]);

  useEffect(()=>{
    if(!authSession?.user||passwordRecovery||!Capacitor.isNativePlatform()||Capacitor.getPlatform()!=='android')return;
    let cancelled=false;
    const check=async()=>{
      if(cancelled)return;
      await syncPendingFlaneuring(authSession);
      await syncPendingGpsSessions(authSession);
    };
    const timer=setInterval(check,5*60*1000);
    return()=>{cancelled=true;clearInterval(timer);};
  },[authSession?.user?.id,passwordRecovery]);

  useEffect(()=>{
    if(passwordRecovery){diagnostics.setContext(null);return;}
    const id=authSession?.user?.id;
    diagnostics.setContext(id||null,{...diagnosticDevice(Capacitor.getPlatform(),navigator.userAgent),version:APP_VERSION});
    if(!id){
      setReadyUser(null);setLoading(false);setProfile(null);setMembers([]);setMembersKnown(false);setPreviousTop5([]);
      setSessions([]);setSchedule({});setGymTemplates({});setDailySteps([]);setPendingSteps([]);setExpeditionDays([]);
      setIsBoss(false);setAdminNotifications([]);setAdminUnreadCount(0);setPendingCount(0);
      setStepsStatus('loading');setStepsDiagnostics(null);setLoadError('');return;
    }
    syncManager.setOwner(id);sessionRevisionRef.current=null;
    const cached=readSnapshot(localStorage,id),items=queueItems(localStorage,id);
    setProfile(cached?.profile||{id,name:authSession.user.user_metadata?.name||'Пользователь'});
    setMembers(cached?.members||[]);setMembersKnown(Array.isArray(cached?.members));setPreviousTop5(cached?.previousTop5||[]);setIsBoss(false);setAdminNotifications([]);setAdminUnreadCount(0);
    setSessions(overlaySessions(cached?.sessions||[],items,mapSession));
    setSchedule(overlaySchedule(cached?.schedule||{},items));
    setGymTemplates(overlayTemplates(cached?.templates||{},items));
    setDailySteps(cached?.dailySteps||[]);setPendingSteps(readPendingSteps(localStorage,id));setExpeditionDays(cached?.expeditionDays||[]);
    setPendingCount(items.length);setSyncProblem('');setLoadError('');setLoading(false);
    setNetworkStatus(navigator.onLine===false?'offline':'checking');
    setStepsStatus(Capacitor.isNativePlatform()?'stale':'web');setReadyUser(id);setBooting(false);
    let active=true,running=null,lastCoach=0,lastNative=0,wasOffline=navigator.onLine===false,authUnavailable=false,rerun=false,queuedRefresh=null;
    function refresh({reconnect=false,launch=false}={}){
      if(!active||authRef.current?.user?.id!==id)return Promise.resolve(false);
      if(navigator.onLine===false){wasOffline=true;setNetworkStatus('offline');if(Capacitor.isNativePlatform())void syncSteps(false,authRef.current,{reason:'offline-resume'});return Promise.resolve(false);}
      if(running){if(reconnect&&wasOffline)rerun=true;return running;}
      const restored=wasOffline||authUnavailable;wasOffline=false;
      running=(async()=>{
        let session;
        try{session=await requireRemoteSession(id);}catch(error){
          if(active&&authRef.current?.user?.id===id){authUnavailable=true;setNetworkStatus(classifySyncError(error,navigator.onLine!==false));if(Capacitor.isNativePlatform()&&(launch||Date.now()-lastNative>=30*60*1000)){lastNative=Date.now();void syncSteps(false,authRef.current,{reason:'auth-unavailable'});}}
          return false;
        }
        if(!active||authRef.current?.user?.id!==id)return false;
        if(authUnavailable)window.dispatchEvent(new Event('forma:session-recovered'));
        authUnavailable=false;
        // Upload acknowledged workouts before reading fresh server data. Each
        // operation has its own existing lock; the core load is independently deduplicated.
        await syncGymOutbox(session,{force:restored});
        if(!active)return false;
        const loaded=await loadData(true,session,{reason:restored?'reconnect':'background'});
        if(!active)return false;
        if(loaded && (!cached?.templates||!Object.keys(cached.templates).length))void loadAuxData('templates',session);
        if(Date.now()-lastCoach>=120000){
          lastCoach=Date.now();void fetchCoachBundle(id).catch(()=>{});
        }
        if(Capacitor.isNativePlatform()&&(launch||restored||Date.now()-lastNative>=30*60*1000)){
          lastNative=Date.now();
          void (async()=>{
            if(!active)return;
            // Backfill once per account/version after a confirmed full authoritative
            // read. Later lifecycle refreshes read the recent window; manual sync may
            // request full history whenever the user wants it.
            const marker='forma:steps-backfill:v2:'+id;
            let fullHistory=true;try{fullHistory=localStorage.getItem(marker)!=='complete';}catch{}
            const completed=await syncSteps(false,session,{fullHistory,reason:fullHistory?'launch-backfill':launch?'launch':'resume'});
            if(completed===true&&fullHistory&&active&&authRef.current?.user?.id===id)try{localStorage.setItem(marker,'complete');}catch{}
            if(!active)return;
            await syncPendingFlaneuring(session);
            if(active)await syncPendingGpsSessions(session);
          })().catch(()=>{});
        }
        return loaded;
      })().catch(()=>false).finally(()=>{running=null;if(rerun&&active){rerun=false;void refresh({reconnect:true});}});
      return running;
    }
    function reconnect(){
      if(queuedRefresh)clearTimeout(queuedRefresh);
      queuedRefresh=setTimeout(()=>{queuedRefresh=null;void refresh({reconnect:true});},250);
    }
    const offline=()=>{if(active){wasOffline=true;syncManager.abortReads();setNetworkStatus('offline');}};
    const visible=()=>{if(document.visibilityState==='visible')reconnect();};
    if(Capacitor.getPlatform()==='android'&&navigator.onLine===false)void syncSteps(false,authRef.current,{reason:'offline-launch'});
    void refresh({launch:true});
    const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void refresh();},30000);
    window.addEventListener('online',reconnect);window.addEventListener('offline',offline);
    window.addEventListener('focus',reconnect);window.addEventListener('forma-resume',reconnect);
    document.addEventListener('visibilitychange',visible);
    return ()=>{active=false;syncManager.setOwner(null);clearTimeout(queuedRefresh);clearInterval(timer);window.removeEventListener('online',reconnect);window.removeEventListener('offline',offline);window.removeEventListener('focus',reconnect);window.removeEventListener('forma-resume',reconnect);document.removeEventListener('visibilitychange',visible);};
  },[authSession?.user?.id,passwordRecovery]);

  useEffect(()=>{
    const id=authSession?.user?.id;
    if(!id||readyUser!==id||passwordRecovery)return;
    if(screen==='members')void loadAuxData('archive',authRef.current);
    if(screen==='gym'||screen==='gym-history')void loadAuxData('templates',authRef.current);
  },[screen,readyUser,authSession?.user?.id,passwordRecovery]);

  useEffect(()=>{
    if(booting||loading||(authSession?.user&&(readyUser!==authSession.user.id||networkStatus!=='online')))return;
    const owner=isBoss?authSession?.user?.id:null;
    let active=true;
    adminWebPushRef.current=false;setAdminWebPushActive(false);
    const refresh=async()=>{
      await clearOtherAdminWebPush(owner);
      if(!owner||!active)return;
      const enabled=await isAdminWebPushActive(owner);
      if(active){adminWebPushRef.current=enabled;setAdminWebPushActive(enabled);}
    };
    void refresh();
    window.addEventListener('focus',refresh);
    return ()=>{active=false;window.removeEventListener('focus',refresh);};
  },[booting,loading,isBoss,authSession?.user?.id,readyUser,networkStatus]);

  async function toggleAdminWebPush(testOnly=false){
    if(!webPushSupported())return await requestDeviceNotificationPermission()?'Локальные уведомления разрешены. Для фоновых открой FORMA в Chrome.':'Разрешите уведомления в настройках устройства';
    if(adminWebPushRef.current&&!testOnly){
      await disableAdminWebPush();adminWebPushRef.current=false;setAdminWebPushActive(false);return 'Фоновые уведомления отключены';
    }
    const result=await enableAdminWebPush(authSession.user.id);
    adminWebPushRef.current=true;setAdminWebPushActive(true);
    return result.test==='accepted'?'Подписка активна. Тест отправлен, проверь уведомление.':result.test?'Подписка активна, но тест не принят сервером доставки.':'Подписка активна. Повторный тест доступен через 2 минуты.';
  }

  useEffect(()=>{
    if(!isBoss||!authSession?.user)return;
    const userId=authSession.user.id,key='forma:admin-notified:v1:'+userId;
    let active=true,busy=false,initialized=false,seen=new Set(),lastRefresh=0;
    try{const saved=localStorage.getItem(key);if(saved!==null){seen=new Set(JSON.parse(saved));initialized=true;}}catch{}
    const refresh=async(force=false)=>{
      if(!active||busy||navigator.onLine===false||(!force&&Date.now()-lastRefresh<30000))return;
      busy=true;lastRefresh=Date.now();
      try{
        const [result,unread]=await Promise.all([
          supabase.from('admin_notifications').select('id,type,title,member_name,member_email,created_at,read_at').eq('recipient_user_id',userId).order('created_at',{ascending:false}).limit(200),
          supabase.from('admin_notifications').select('id',{count:'exact',head:true}).eq('recipient_user_id',userId).is('read_at',null)
        ]);
        if(result.error)throw result.error;
        if(!active)return;
        const rows=result.data||[];
        setAdminNotifications(rows);
        setAdminUnreadCount(unread.error?countUnread(rows):Number(unread.count)||0);
        const fresh=newAdminNotifications(rows,seen,initialized);
        initialized=true;
        for(const row of rows)seen.add(row.id);
        try{localStorage.setItem(key,JSON.stringify([...seen].slice(-1000)));}catch{}
        for(const row of fresh){
          if(!active)break;
          if(!adminWebPushRef.current)await showDeviceNotification(row.title,row.member_name||'Участник FORMA',notificationId(row.id),'admin');
        }
      }catch(err){console.warn('Forma admin notifications refresh failed',err);}
      finally{busy=false;}
    };
    refresh();
    const channel=supabase.channel('forma-admin-notifications-'+userId)
      .on('postgres_changes',{event:'*',schema:'public',table:'admin_notifications',filter:'recipient_user_id=eq.'+userId},()=>void refresh(true)).subscribe();
    const onFocus=()=>void refresh();const onOnline=()=>void refresh(true);
    const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void refresh();},30000);
    window.addEventListener('focus',onFocus);window.addEventListener('online',onOnline);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',onFocus);window.removeEventListener('online',onOnline);supabase.removeChannel(channel);};
  },[isBoss,authSession?.user?.id]);


  async function syncSteps(requestPermission=false,sessionOverride=authSession,{fullHistory=false,reason='auto'}={}){
    const id=sessionOverride?.user?.id;
    const current=()=>authRef.current?.user?.id===id;
    if(!id||!current()||stepsSyncLock.current)return false;
    if(!Capacitor.isNativePlatform()){setStepsStatus('web');return false;}
    stepsSyncLock.current=true;setStepsSyncing(true);
    try{
      const end=new Date();
      const provider=await readSystemSteps({health:Health,recording:Capacitor.getPlatform()==='android'?SystemSteps:null,owner:id,now:end,manual:requestPermission,fullHistory});
      if(!current())return false;
      const snapshot=readSnapshot(localStorage,id);
      let stored=Array.isArray(snapshot?.dailySteps)?snapshot.dailySteps:[];
      // Persist actual observations first, including without connectivity.
      let pending=queueStepObservations(localStorage,id,provider,stored);
      setPendingSteps(pending);
      const visible=displayStepRows(stored,pending);
      const freshness=stepsFreshness(visible,end);
      setStepsDiagnostics({native:true,checkedAt:provider.checkedAt,latest:freshness.latest,
        days:provider.daily.length+provider.fallback.length,history:provider.history,reason,
        fullHistory,provider:provider.mode,providerReason:provider.reason,pending:pending.length});
      if(navigator.onLine===false){setStepsStatus('offline');return false;}
      // Authenticate before any remote operation; offline identity is not a token.
      let verified;try{verified=await requireRemoteSession(id);}catch{if(current())setStepsStatus('offline');return false;}
      if(!current())return false;
      if(!snapshot||stored.some(row=>!row.source)){
        const start=addYears(end,-1);
        const {data,error}=await stepDeadline(()=>supabase.from('daily_steps').select('date,steps,source,updated_at')
          .eq('user_id',id).gte('date',localDateKey(start)).order('date',{ascending:true}),25000,'step history');
        if(error)throw error;
        if(!current())return false;
        stored=data||[];patchSnapshot(localStorage,id,()=>({dailySteps:stored}));setDailySteps(stored);
      }
      const changed=pendingStepUploads(pending,stored);
      if(changed.length){
        // RPC accepts legacy fallback label android_step_counter for Google
        // Recording. It is not the former app-owned accumulator.
        const {data,error}=await stepDeadline(()=>supabase.rpc('forma_sync_daily_steps',{p_rows:changed.map(r=>({...r,user_id:id}))}),25000,'step upload');
        if(error)throw error;
        if(!current())return false;
        if(!Array.isArray(data?.rows)||changed.some(r=>!data.rows.some(x=>x.date===r.date)))throw Error('Missing authoritative step results');
        syncManager.invalidate('core',{cancel:true});
        const updates=data.rows;
        const merge=before=>[...new Map([...before,...updates].map(row=>[row.date,row])).values()].sort((a,b)=>a.date.localeCompare(b.date));
        if(!patchSnapshot(localStorage,id,before=>({dailySteps:merge(before.dailySteps||stored)})))throw Error('Local step confirmation not saved');
        setDailySteps(prev=>merge(prev));
        pending=acknowledgeSteps(localStorage,id,changed,updates);
        setPendingSteps(pending);
        if(Number(data.changed)>0)void loadData(true,verified,{scope:'members',reason:'mutation'}).catch(()=>{});
      }
      // Clear observations superseded by authoritative storage, without writes.
      const latest=readSnapshot(localStorage,id)?.dailySteps||stored;
      const obsolete=pending.filter(r=>!pendingStepUploads([r],latest).length);
      if(obsolete.length){pending=acknowledgeSteps(localStorage,id,obsolete,latest);setPendingSteps(pending);}
      if(!current())return false;
      setStepsStatus(provider.status==='ready'&&stepsFreshness(displayStepRows(latest,pending),end).stale?'stale':provider.status);
      return provider.mode==='health_connect'&&provider.status==='ready';
    }catch(err){
      console.warn('Forma steps sync failed',err);
      if(current())setStepsStatus('error');
      return false;
    }finally{
      stepsSyncLock.current=false;
      if(current())setStepsSyncing(false);
    }
  }

  function navigate(next){
    if(next===screen){
      if(!Capacitor.isNativePlatform())resetWebPageScroll();
      return;
    }
    const depth=(window.history.state?.formaDepth||0)+1;
    window.history.pushState({...window.history.state,formaScreen:next,formaDepth:depth},'');
    setScreen(next);
  }

  function goBack(fallback='home'){
    const depth=window.history.state?.formaDepth||0;
    if(depth>0)window.history.back();
    else setScreen(fallback);
  }

  function resetHome(){
    const depth=window.history.state?.formaDepth||0;
    if(depth>0)window.history.go(-depth);
    else setScreen('home');
  }

  async function loadAuxData(kind,session=authRef.current){
    const id=session?.user?.id;
    if(!id||authRef.current?.user?.id!==id)return false;
    try{await requireRemoteSession(id);}catch{return false;}
    if(authRef.current?.user?.id!==id)return false;
    const result=await syncManager.run(kind,async({signal,current})=>{
      const data=await (kind==='archive'?readApi.archive(signal):readApi.templates(id,signal));
      if(!current()||authRef.current?.user?.id!==id)return;
      if(kind==='archive'){
        setPreviousTop5(data||[]);
        patchSnapshot(localStorage,id,()=>({previousTop5:data||[]}));
      }else{
        const templates={};
        (data||[]).forEach(t=>{templates[t.gym_group]={baseRows:t.base_rows||[],extraRows:t.extra_rows||[],updatedAt:t.updated_at};});
        setGymTemplates(overlayTemplates(templates,queueItems(localStorage,id)));
        patchSnapshot(localStorage,id,()=>({templates}));
      }
    },{ttlMs:kind==='archive'?30*60*1000:10*60*1000});
    return result.ok;
  }

  async function loadData(silent=false,sessionOverride=authSession,progress={}){
    if(!sessionOverride?.user)return false;
    const id=sessionOverride.user.id;
    const current=()=>authRef.current?.user?.id===id;
    if(!current())return false;
    if(navigator.onLine===false){setNetworkStatus('offline');return false;}
    try{await requireRemoteSession(id);}catch(error){if(current())setNetworkStatus(classifySyncError(error,navigator.onLine!==false));return false;}
    if(!current())return false;
    const scope=progress.scope||'all';
    const sequence=scope==='all'?++refreshStatusSequence.current:refreshStatusSequence.current;
    const reason=progress.reason||'mutation';
    const force=reason==='mutation'||reason==='reconnect'||reason==='manual';
    const afterCurrent=reason==='mutation'||reason==='manual';
    const options={force,afterCurrent};
    progress.onProgress?.(44,'Подключаемся к базе');
    const core=scope==='members'?Promise.resolve({ok:true,skipped:true}):syncManager.run('core',async({signal,current:valid})=>{
      const revision=sessionRevisionRef.current?.owner===id?sessionRevisionRef.current.value:null;
      const result=await readApi.core(id,localDateKey(addYears(new Date(),-1)),signal,revision);
      if(!valid()||!current())return;
      const before=readSnapshot(localStorage,id)||{},items=queueItems(localStorage,id),patch={};
      if(result.profile){
        const p=before.profile||{};
        patch.profile={...p,...result.profile,points:p.points??result.profile.points??0,rank:p.rank??null,seriesCount:Number(p.seriesCount)||0};
        setProfile(patch.profile);
      }
      if(Array.isArray(result.sessions)){
        patch.sessions=result.sessions.map(mapSession);
        sessionRevisionRef.current=typeof result.sessions_revision==='string'?{owner:id,value:result.sessions_revision}:null;
        setSessions(overlaySessions(patch.sessions,items,mapSession));
      }
      if(Array.isArray(result.plans)){
        const loadedSessions=patch.sessions||before.sessions||[],plans={};
        result.plans.forEach(p=>{
          const completedOnDate=loadedSessions.some(s=>s.date===p.date&&isQualifyingSession(s));
          plans[p.date]={type:p.type,status:completedOnDate?'completed':'planned',customTitle:p.custom_title||'',updatedAt:p.updated_at};
        });
        patch.schedule=plans;setSchedule(overlaySchedule(plans,items));
      }
      if(Array.isArray(result.daily_steps)){
        patch.dailySteps=result.daily_steps.filter(x=>x.steps!=null&&Number.isFinite(Number(x.steps))).map(x=>({date:x.date,steps:Number(x.steps),source:x.source||'',updated_at:x.updated_at||null}));
        setDailySteps(patch.dailySteps);
      }
      if(Array.isArray(result.expedition_days)){
        patch.expeditionDays=result.expedition_days.map(x=>({...x,distance:Number(x.distance)||0,pointCount:Number(x.point_count)||0}));
        setExpeditionDays(patch.expeditionDays);
      }
      if(Object.prototype.hasOwnProperty.call(result,'boss'))setIsBoss(!!result.boss);
      const saved=patchSnapshot(localStorage,id,()=>patch);
      setPendingCount(items.length);
      if(!saved)setSyncProblem('Не удалось обновить локальную копию истории. Проверь свободное место на устройстве.');
      const errors=Object.values(result.errors||{});
      if(errors.length){
        if(Object.keys(patch).length)throw Object.assign(new Error('Часть данных не обновилась'),{code:'SYNC_PARTIAL'});
        throw errors[0];
      }
      diagnostics.markSync(id,{queueCount:items.length,confirmed:true});
      void diagnostics.flush(id,sendDiagnosticReport);
    },{...options,ttlMs:120000});
    const members=scope==='core'?Promise.resolve({ok:true,skipped:true}):syncManager.run('members',async({signal,current:valid})=>{
      const result=await readApi.members(signal);
      if(!valid()||!current())return;
      const before=readSnapshot(localStorage,id)||{},oldMembers=before.members||[];
      const avatarPaths=new Map((result.avatars||[]).map(a=>[a.user_id,a.avatar_path]));
      const recentActivities=new Map((result.member_latest||[]).map(a=>[a.user_id,a]));
      const previous=new Map(oldMembers.map(m=>[m.id,m]));
      const publicAvatar=path=>path?supabase.storage.from('forma-avatars').getPublicUrl(path).data?.publicUrl:null;
      const leaderboardReady=Array.isArray(result.leaderboard)&&!result.errors?.leaderboard;
      const leaderboard=(leaderboardReady?result.leaderboard:oldMembers).map(member=>{
        const prior=previous.get(member.id)||{},a=recentActivities.get(member.id);
        const gap=a?.activity_date==null?null:daysBetween(a.activity_date,localDateKey());
        const when=gap==null?'':gap===0?'сегодня':gap===1?'вчера':gap>=0?gap+' дн. назад':formatDate(a.activity_date);
        const avatarPath=Array.isArray(result.avatars)?(avatarPaths.get(member.id)||null):(prior.avatar_path||member.avatar_path||null);
        return {...member,avatar_path:avatarPath,avatar_url:publicAvatar(avatarPath),last_activity_label:Array.isArray(result.member_latest)?(a?(activityMeta(a.activity_type)?.label||a.activity_type)+' · '+when:null):(prior.last_activity_label||null)};
      });
      const me=leaderboard.find(x=>x.id===id);
      const scorePatch={};
      if(leaderboardReady)Object.assign(scorePatch,{points:me?.points||0,rank:me?.rank||null,seriesCount:Number(me?.series_count)||0});
      if(Array.isArray(result.avatars))Object.assign(scorePatch,{avatar_path:avatarPaths.get(id)||null,avatar_url:publicAvatar(avatarPaths.get(id))});
      if(leaderboardReady||oldMembers.length)setMembers(leaderboard);
      if(leaderboardReady)setMembersKnown(true);
      if(Object.keys(scorePatch).length)setProfile(p=>p?{...p,...scorePatch}:p);
      patchSnapshot(localStorage,id,latest=>({...(leaderboardReady||oldMembers.length?{members:leaderboard}:{}),profile:{...(latest.profile||{id}),...scorePatch}}));
      const errors=Object.values(result.errors||{});
      if(errors.length)throw (result.leaderboard||result.avatars||result.member_latest)?Object.assign(new Error('Часть данных участников не обновилась'),{code:'SYNC_PARTIAL'}):errors[0];
    },{...options,ttlMs:180000});
    const [mainResult,memberResult]=await Promise.all([core,members]);
    if(!current()||mainResult.cancelled||memberResult.cancelled)return false;
    void diagnostics.flush(id,sendDiagnosticReport);
    if(sequence!==refreshStatusSequence.current)return scope==='members'?memberResult.ok:mainResult.ok;
    if(navigator.onLine===false){setNetworkStatus('offline');return false;}
    const errors=[mainResult,memberResult].filter(r=>!r.ok).map(r=>r.error).filter(Boolean);
    if(mainResult.ok&&memberResult.ok){if(scope==='all'){setNetworkStatus('online');setLoadError('');}}
    else if(errors.some(error=>classifySyncError(error,true)==='auth'))setNetworkStatus('auth');
    else if(mainResult.ok||memberResult.ok)setNetworkStatus('partial');
    else setNetworkStatus(errors.length?classifySyncError(errors[0],true):'checking');
    progress.onProgress?.(78,'Подготавливаем главный экран');
    return scope==='members'?memberResult.ok:mainResult.ok;
  }

  async function savePlan(date,type,customTitle='',status='planned'){
    if(!authSession?.user)return;
    const id=authSession.user.id;
    const finalStatus=isFuture(date)?'planned':status;
    const {error}=await supabase.from('plans').upsert({
      user_id:authSession.user.id,date,type,custom_title:customTitle||null,status:finalStatus,updated_at:new Date().toISOString()
    });
    if(error)throw error;
    if(authRef.current?.user?.id!==id)return;
    setSchedule(cur=>({...cur,[date]:{type,status:finalStatus,customTitle,updatedAt:Date.now()}}));
    patchSnapshot(localStorage,id,before=>({schedule:{...before.schedule,[date]:{type,status:finalStatus,customTitle,updatedAt:new Date().toISOString()}}}));
    syncManager.invalidate('core',{cancel:true});
  }

  async function deletePlan(date){
    if(!authSession?.user)return;
    const id=authSession.user.id;
    const {error}=await supabase.from('plans').delete().eq('user_id',id).eq('date',date);
    if(error)throw error;
    if(authRef.current?.user?.id!==id)return;
    setSchedule(cur=>{const next={...cur};delete next[date];return next;});
    patchSnapshot(localStorage,id,before=>{const next={...before.schedule};delete next[date];return {schedule:next};});
    syncManager.invalidate('core',{cancel:true});
  }

  async function sendProposal(title){
    if(!authSession?.user||!title.trim())return;
    const {error}=await supabase.from('activity_proposals').insert({user_id:authSession.user.id,title:title.trim()});
    if(error)throw error;
  }

  function openAdd(){
    setDraftDateKey(selectedDateKey||localDateKey());
    navigate('add-training');
  }

  function openFavorite(type){
    setDraftDateKey(selectedDateKey||localDateKey());
    navigate(type);
  }

  async function chooseType(type){
    if(type==='outdoor'){navigate('outdoor');return;}
    await savePlan(draftDateKey,type,'','planned');navigate(type);
  }

  async function syncPendingFlaneuring(sessionOverride=authSession){
    if(!sessionOverride?.user||!Capacitor.isNativePlatform()||Capacitor.getPlatform()!=='android'||flaneuringSyncLock.current)return false;
    flaneuringSyncLock.current=true;
    let synced=false;
    try{
      for(let i=0;i<20;i++){
        const completed=await Flaneuring.getCompleted();
        if(!completed?.sessionId||!completed?.endedAt)break;
        const payload={...flaneuringPayload(completed),emitGpsFinish:true};
        await saveSession(payload);
        await Flaneuring.clearCompleted({sessionId:completed.sessionId});
        synced=true;
      }
      return synced;
    }catch(err){
      console.warn('Forma flaneuring pending sync failed',err);
      return synced;
    }finally{
      flaneuringSyncLock.current=false;
    }
  }

  async function recoverUnassignedGps(){
    const id=authRef.current?.user?.id;
    const pending=loadPendingGpsSessions();
    const unknown=pending.filter(item=>!item.ownerId);
    if(!id||!unknown.length)return;
    if(!window.confirm('Найдено '+unknown.length+' сохранённых GPS-записей старой версии без идентификатора аккаунта. Подтверждаешь, что это твои тренировки?'))return;
    if(authRef.current?.user?.id!==id)return;
    persistPendingGpsSessions(pending.map(item=>item.ownerId?item:{...item,ownerId:id,emitGpsFinish:false}));
    await syncPendingGpsSessions(authRef.current);
  }
  async function syncPendingGpsSessions(sessionOverride=authSession){
    if(!sessionOverride?.user||gpsPendingSyncLock.current)return false;
    const queue=loadPendingGpsSessions().filter(item=>item.ownerId===sessionOverride.user.id);
    if(!queue.length)return false;
    gpsPendingSyncLock.current=true;
    let synced=false;
    try{
      for(const payload of queue){
        try{
          await saveSession(payload);
          removePendingGpsSession(payload?.draftId||payload?.id);
          synced=true;
        }catch(err){
          console.warn('Forma pending GPS session sync failed',err);
          break;
        }
      }
      return synced;
    }finally{
      gpsPendingSyncLock.current=false;
    }
  }

  async function syncGymOutbox(sessionOverride=authRef.current,{force=false}={}){
    const id=sessionOverride?.user?.id;
    if(!id||queueBusy.current||navigator.onLine===false||authRef.current?.user?.id!==id)return false;
    if(!queueItems(localStorage,id).length){workoutRetry.success(id);return true;}
    if(!workoutRetry.ready(id,force))return false;
    queueBusy.current=true;
    const current=()=>authRef.current?.user?.id===id;
    try{
      await requireRemoteSession(id);
      if(!current())return false;
      if(failedOutboxOwner.current===id)diagnostics.markRetry(id);
      const hadExpedition=queueItems(localStorage,id).some(item=>item.expeditionDays?.length);
      const result=await drainOutbox(localStorage,id,{
        canContinue:current,
        upload:async item=>{
          if(item.kind==='templates'){
            const groups=item.rows.map(r=>r.gym_group);
            const {data:remote,error}=await supabase.from('gym_templates').select('gym_group,updated_at,base_rows,extra_rows').eq('user_id',id).in('gym_group',groups);
            if(error)throw error;
            if((remote||[]).some(r=>Date.parse(r.updated_at)>Date.parse(item.rows.find(x=>x.gym_group===r.gym_group)?.updated_at||0)))return {conflict:true,remote};
            if(!current())throw Error('account_changed');
            const {error:saveError}=await supabase.from('gym_templates').upsert(item.rows,{onConflict:'user_id,gym_group'});
            if(saveError)throw saveError;
            return {rows:item.rows};
          }
          if(!current())throw Error('account_changed');
          return uploadWorkout(supabase,item,id);
        },
        ack:async(item,response)=>{
          if(item.kind==='session'){
            syncManager.invalidate('core',{cancel:true});
            const saved=mapSession(response.row);
            const plan=mapSavedPlan(response.plan);
            const cached=patchSnapshot(localStorage,id,before=>({sessions:[...(before.sessions||[]).filter(s=>s.id!==saved.id),saved],schedule:{...before.schedule,[saved.date]:plan}}));
            if(!cached)throw Error('Не удалось сохранить подтверждение синхронизации на устройстве');
            if(current()){
              const remaining=queueItems(localStorage,id).filter(x=>x.id!==item.id);
              setSessions(prev=>overlaySessions(prev.filter(s=>s.id!==saved.id).concat(saved),remaining,mapSession));
              setSchedule(prev=>overlaySchedule({...prev,[saved.date]:plan},remaining));
            }
          }else{
            syncManager.invalidate('templates',{cancel:true});
            const rows=response.conflict?(response.remote||[]):response.rows;
            const update=Object.fromEntries(rows.map(r=>[r.gym_group,{baseRows:r.base_rows,extraRows:r.extra_rows,updatedAt:r.updated_at}]));
            patchSnapshot(localStorage,id,before=>({templates:{...before.templates,...update}}));
            if(current())setGymTemplates(prev=>overlayTemplates({...prev,...update},queueItems(localStorage,id).filter(x=>x.id!==item.id)));
            if(response.conflict&&current())setSyncProblem('На другом устройстве есть более свежая программа. История тренировки сохранена, удалённый шаблон не перезаписан.');
          }
        }
      });
      if(current()){
        failedOutboxOwner.current=null;workoutRetry.success(id);
        const pending=queueItems(localStorage,id).length;
        setPendingCount(pending);
        diagnostics.markSync(id,{queueCount:pending,confirmed:result>0});
        if(result){
          window.dispatchEvent(new Event('forma:gym-synced'));
          // Expedition days belong to core as well, so refresh core if at least
          // one expedition was in this drained batch; ordinary saves need rank only.
          await loadData(true,authRef.current,{scope:hadExpedition?'all':'members',reason:'mutation'});
          void diagnostics.flush(id,sendDiagnosticReport);
        }
      }
      return true;
    }catch(error){
      if(current()){
        failedOutboxOwner.current=id;workoutRetry.fail(id);
        const pending=queueItems(localStorage,id).length;setPendingCount(pending);
        diagnostics.markSync(id,{queueCount:pending});
        setSyncProblem(error?.code==='23505'?'Конфликт сохранения. Тренировка остаётся на устройстве; дубликат не отправлен.':'Синхронизация ожидается. Тренировки сохранены на устройстве.');
      }
      return false;
    }finally{queueBusy.current=false;}
  }

  async function saveSession(payload){
    if(isFuture(payload.date)){
      await savePlan(payload.date,payload.type,payload.title||'','planned');
      setSelectedDateKey(payload.date);
      resetHome();
      return;
    }

    const row={
      ...(payload.draftId?{id:payload.draftId}:{}),
      ...(payload.trainerPlanId?{coach_plan_id:payload.trainerPlanId}:{}),
      user_id:authSession.user.id,
      number:null,
      type:payload.type,
      date:payload.date,
      title:payload.title||null,
      distance:payload.distance??null,
      duration:payload.duration??null,
      steps:payload.steps??null,
      workout_text:payload.workoutText||null,
      combat_type:payload.combatType||null,
      hike_days:payload.hikeDays??null,
      hike_distance:payload.hikeDistance??null,
      gym_group:payload.gymGroup||null,
      base_rows:payload.baseRows||null,
      extra_rows:payload.extraRows||null,
      rating_eligible:payload.ratingEligible??(payload.type==='moto'?false:(payload.date===localDateKey())),
      tracking_mode:payload.trackingMode||'manual',
      gps_verified:payload.gpsVerified===true,
      moving_duration:payload.movingDuration??null,
      stop_duration:payload.stopDuration??null,
      stop_count:payload.stopCount??0,
      transport_distance:payload.transportDistance??null,
      walking_distance:payload.walkingDistance??null,
      elevation_gain:payload.elevationGain??null,
      elevation_min:payload.elevationMin??null,
      elevation_max:payload.elevationMax??null,
      auto_ended:payload.autoEnded===true,
      gps_filtered_points:payload.gpsFilteredPoints??payload.filteredPoints??0,
      gps_discontinuities:payload.gpsDiscontinuities??payload.discontinuities??0,
      gps_spoof_detected:payload.gpsSpoofDetected===true||payload.spoofDetected===true,
      avg_speed:payload.avgSpeed??null,
      max_speed:payload.maxSpeed??null,
      route_points:payload.routePoints||null,
      started_at:payload.startedAt||null,
      ended_at:payload.endedAt||null,
      confirmed:true,
    };

    const id=authRef.current?.user?.id;
    if(!id||row.user_id!==id)throw Error('Нужно войти в FORMA.');
    // Every confirmed activity gets a stable id and a durable account-scoped outbox item.
    // A native GPS draft has its own persistent identifier; it may be retried safely.
    row.id=payload.draftId||crypto.randomUUID();
    enqueue(localStorage,id,{id:row.id,kind:'session',row,emitGpsFinish:payload.emitGpsFinish===true});
    const items=queueItems(localStorage,id);
    setSessions(prev=>overlaySessions(prev,items,mapSession));
    setSchedule(prev=>overlaySchedule(prev,items));
    setPendingCount(items.length);diagnostics.markSync(id,{queueCount:items.length});setSyncProblem('');
    setSaveNotice('Тренировка сохранена на устройстве · ожидает синхронизации');
    setTimeout(()=>setSaveNotice(''),3500);
    setSelectedDateKey(payload.date);
    if(!payload.trainerPlanId)resetHome();
    void syncGymOutbox(authRef.current);
  }

  async function saveExpedition(payload){
    const id=authRef.current?.user?.id;
    if(!id)throw new Error('Нужно войти в Forma.');
    const days=(payload.days||[]).filter(d=>d.date&&Number(d.pointCount||0)>=2);
    if(!days.length)throw new Error('Недостаточно контрольных GPS-точек для подтверждения дней похода.');
    const row={
      id:payload.draftId||crypto.randomUUID(),user_id:id,number:null,type:'hike',date:payload.startDate,
      title:payload.title||'Многодневный поход',distance:payload.distance??0,duration:payload.duration??null,
      hike_days:days.length,hike_distance:payload.distance??0,rating_eligible:false,
      tracking_mode:'expedition',gps_verified:true,moving_duration:payload.movingDuration??null,
      transport_distance:payload.transportDistance??null,route_points:payload.routePoints||null,
      started_at:payload.startedAt||null,ended_at:payload.endedAt||null,confirmed:true,
    };
    const expeditionDays=days.map(d=>({event_date:d.date,distance:Math.max(0,Number(d.distance)||0),
      point_count:Math.max(0,Number(d.pointCount)||0),verified:true}));
    enqueue(localStorage,id,{id:row.id,kind:'session',row,expeditionDays,emitGpsFinish:true});
    const items=queueItems(localStorage,id);
    setSessions(prev=>overlaySessions(prev,items,mapSession));
    setSchedule(prev=>overlaySchedule(prev,items));
    setPendingCount(items.length);diagnostics.markSync(id,{queueCount:items.length});setSyncProblem('');
    setSaveNotice('Поход сохранён на устройстве · ожидает синхронизации');
    setTimeout(()=>setSaveNotice(''),3500);
    setSelectedDateKey(payload.startDate);resetHome();
    void syncGymOutbox(authRef.current);
  }

  async function updateSession(id,patch={}){
    const target=sessions.find(s=>s.id===id);
    if(!target)throw new Error('Тренировка не найдена.');
    if(target.pending_sync)throw new Error('Тренировка сохранена локально. Редактирование истории доступно после синхронизации.');
    if(!canEditSession(target))throw new Error('Редактирование доступно только 24 часа после сохранения.');

    const changes={
      title:(patch.title??target.title??activityMeta(target.type)?.label??'').trim()||null,
      edited_at:new Date().toISOString(),
    };
    if(['bike','run','hike','moto','flaneuring'].includes(target.type)&&patch.distance!==undefined){
      const nextDistance=Math.max(0,Number(patch.distance)||0);
      changes.distance=nextDistance;
      changes.distance_corrected=Math.abs(nextDistance-Number(target.distance||target.hikeDistance||0))>0.0001||target.distanceCorrected;
      if(target.type==='hike')changes.hike_distance=nextDistance;
    }

    const {error}=await supabase.from('sessions').update(changes).eq('id',id).eq('user_id',authSession.user.id);
    if(error)throw error;
    await savePlan(target.date,target.type,changes.title||'','completed');
    await loadData(true);
  }

  async function deleteSession(id){
    const target=sessions.find(s=>s.id===id);
    if(!target)return;
    if(target.pending_sync)throw new Error('Дождись синхронизации перед удалением сохранённой тренировки.');

    const {error}=await supabase.from('sessions').delete().eq('id',id);
    if(error)throw error;

    const remaining=sessions
      .filter(s=>s.id!==id&&s.date===target.date&&isHistorySession(s))
      .sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));

    if(remaining.length){
      const last=remaining[0];
      await savePlan(last.date,last.type,last.title||'',isQualifyingSession(last)?'completed':'planned');
    }else{
      await deletePlan(target.date);
    }

    await loadData();
  }

  async function saveTemplates(templates){
    const updatedAt=new Date().toISOString();
    const rows=Object.entries(templates).map(([group,{baseRows,extraRows}])=>({
      user_id:authSession.user.id,gym_group:group,base_rows:baseRows,extra_rows:extraRows,updated_at:updatedAt
    }));
    const id=authRef.current?.user?.id;
    if(!id||rows.some(row=>row.user_id!==id))throw Error('Нужно войти в FORMA.');
    enqueue(localStorage,id,{id:'templates-'+crypto.randomUUID(),kind:'templates',rows});
    const saved=Object.fromEntries(Object.entries(templates).map(([id,template])=>[id,{...template,updatedAt}]));
    setGymTemplates(current=>({...current,...saved}));
    setPendingCount(queueItems(localStorage,id).length);
    void syncGymOutbox(authRef.current);
  }

  function saveTemplate(group,baseRows,extraRows){
    return saveTemplates({[group]:{baseRows,extraRows}});
  }

  function requestTemplateChange(templates,repeat=false){
    const nonempty=GROUPS.filter(({id})=>Object.hasOwn(templates,id)&&
      [...(gymTemplates[id]?.baseRows??[]),...(gymTemplates[id]?.extraRows??[])].some(row=>row.exercise));
    const change={templates,repeat,slots:nonempty.map(({id})=>GROUPS.findIndex(group=>group.id===id)+1)};
    setGymTemplateChange(change);
    setGymTemplateError('');
    if(!nonempty.length)void confirmTemplateChange(change);
  }

  async function confirmTemplateChange(change){
    if(gymTemplateBusy.current)return;
    gymTemplateBusy.current=true;
    setGymTemplateSaving(true);
    setGymTemplateError('');
    try{
      await saveTemplates(change.templates);
      setGymTemplateChange(null);
      if(change.repeat){
        setManualGroup(localStorage,authSession.user.id,'custom');
        if(screen==='gym-history')goBack('gym');
        else navigate('gym');
      }
    }catch(error){
      setGymTemplateError(error.message||'Не удалось обновить программу.');
    }finally{
      gymTemplateBusy.current=false;
      setGymTemplateSaving(false);
    }
  }

  function repeatGymSession(session){
    requestTemplateChange({custom:repeatTemplate(session)},true);
  }

  async function markNotificationsRead(){
    if(!isBoss||!authSession?.user)return;
    const unread=adminNotifications.filter(n=>!n.read_at).map(n=>n.id);
    if(!unread.length)return;
    const readAt=new Date().toISOString();
    const {error}=await supabase
      .from('admin_notifications')
      .update({read_at:readAt})
      .in('id',unread)
      .eq('recipient_user_id',authSession.user.id);
    if(error)throw error;
    setAdminNotifications(cur=>cur.map(n=>unread.includes(n.id)?{...n,read_at:readAt}:n));
    setAdminUnreadCount(cur=>Math.max(0,cur-unread.length));
    const {count,error:countError}=await supabase.from('admin_notifications').select('id',{count:'exact',head:true}).eq('recipient_user_id',authSession.user.id).is('read_at',null);
    if(!countError)setAdminUnreadCount(Number(count)||0);
  }

  async function finishAccountDeletion(id){
    if(authRef.current?.user?.id!==id)return;
    // Stop all user-specific requests before deleting local copies. Do not retain
    // old identity for background writes while GoTrue clears the revoked session.
    syncManager.setOwner(null);diagnostics.setContext(null);
    setBooting(true);
    if(Capacitor.getPlatform()==='android')void SystemSteps.stop({userId:id}).catch(()=>{});
    try{
      clearDeletedAccountStorage(localStorage,id,{clearAuth:false});
      // GPS queue is now owner-scoped. Preserve other users and legacy unassigned
      // records rather than discarding them as a side effect of account deletion.
      persistPendingGpsSessions(loadPendingGpsSessions().filter(item=>item.ownerId!==id));
      const draft=loadExpeditionDraft();
      if(draft?.ownerId===id||draft?.userId===id)persistExpeditionDraft(null);
    }catch{/* never undo remote deletion for a storage failure */}
    try{if(authRef.current?.user?.id===id)await supabase.auth.signOut({scope:'local'});}catch{/* remote account is already gone */}
    try{clearDeletedAccountStorage(localStorage,id);}catch{/* local storage can be unavailable */}
    if(authRef.current?.user?.id===id){
      authRef.current=null;setAuthSession(null);setReadyUser(null);setScreen('home');
    }
    if(!authRef.current?.user){setAuthNotice('Аккаунт удалён.');setBooting(false);}
  }

  function requestTrainer(){setTrainerOpen(true);}

  if(booting||(authSession&&!passwordRecovery&&readyUser!==authSession.user.id))return <SplashScreen progress={bootProgress} stage={bootStage}/>;
  if(passwordRecovery)return <PasswordRecoveryScreen session={authSession} onComplete={message=>{setPasswordRecovery(false);setAuthNotice(message);}} onExpired={()=>{setPasswordRecovery(false);setAuthNotice('Введите e-mail и запросите новую ссылку для восстановления.');}}/>;
  if(!authSession)return <AuthScreen initialNotice={authNotice}/>;
  // Cached data remains available even if a background request fails.

  const season=seasonKey();
  return <div className={`app-shell-dark season-${season} screen-${screen}${Capacitor.isNativePlatform()?'':' web-shell'}${desktop?' forma-desktop':''}`}>
    <SeasonalAtmosphere season={season}/>
    {desktop&&<DesktopNav screen={screen} profile={profile} onNavigate={navigate}/>}
    {screen==='planner'&&<Suspense fallback={<main className="sub-screen fd-screen">Загружаем календарь…</main>}><DesktopPlanner key={userId} userId={userId} profile={profile} members={members} schedule={schedule} initialDate={selectedDateKey} onLegacySave={savePlan} onLegacyDelete={deletePlan} onOpenGym={()=>navigate('coach-workout')} onBack={()=>goBack('home')}/></Suspense>}
    {screen==='home'&&<Home desktop={desktop} userId={userId} updateUnread={appUpdate.notice?.status==='available'&&appUpdate.notice.unread} onNavigate={navigate} onOpenProfile={()=>navigate('profile')} schedule={schedule} sessions={numberedSessions} profile={profile} dailySteps={dailySteps} visibleSteps={displayStepRows(dailySteps,pendingSteps)} expeditionDays={expeditionDays} saveNotice={saveNotice} syncNotice={loadPendingGpsSessions().some(item=>!item.ownerId)?'Есть сохранённые GPS-записи старой версии. Подтверди аккаунт для синхронизации.':pendingCount?('Ожидает синхронизации: '+pendingCount+' · данные на устройстве'):networkNotice(networkStatus)||syncProblem} onSyncOffline={()=>{const id=authRef.current?.user?.id;if(!id)return;void recoverUnassignedGps().then(async()=>{let verified;try{verified=await requireRemoteSession(id);}catch(error){setNetworkStatus(classifySyncError(error,navigator.onLine!==false));if(Capacitor.isNativePlatform())void syncSteps(false,authRef.current,{reason:'manual-offline'});return;}await syncGymOutbox(verified,{force:true});await loadData(true,verified,{reason:'manual'});window.dispatchEvent(new Event('forma:session-recovered'));if(Capacitor.isNativePlatform())void syncSteps(false,verified,{reason:'manual-reconnect'});}).catch(()=>setSyncProblem('Не удалось обновить данные. Локальная копия сохранена.'));}} isBoss={isBoss} adminNotifications={adminNotifications} adminUnreadCount={adminUnreadCount} adminWebPushActive={adminWebPushActive} onToggleAdminWebPush={toggleAdminWebPush} onTrainer={requestTrainer} onMarkNotificationsRead={markNotificationsRead} stepsStatus={stepsStatus} stepsSyncing={stepsSyncing} onEnableSteps={()=>syncSteps(true,authSession,{fullHistory:true,reason:'manual'})} onOpenSteps={()=>navigate('steps-history')} onOpenFeed={()=>navigate('feed')} selectedDateKey={selectedDateKey} setSelectedDateKey={setSelectedDateKey} onSavePlan={savePlan} onDeletePlan={deletePlan} onProposal={sendProposal} onOpenWorkout={openAdd}
      favoriteIds={favoriteIds} onOpenFavorite={openFavorite}
      programDay={programDay} onOpenProgram={()=>navigate('forma100')}/>}
    {screen==='challenges'&&<Challenges desktop={desktop} members={members} key={userId} userId={userId} today={programToday}
      sessions={numberedSessions} steps={dailySteps} program={program} onBack={()=>goBack('home')}
      onOpenProgram={()=>navigate('forma100')}/>}
    {screen==='forma100'&&program.baseline&&<Forma100 key={userId} userId={userId} baseline={program.baseline}
      name={profile?.name} today={programToday} onBack={()=>goBack('challenges')}/>}
    {screen==='forma100'&&!program.baseline&&<main className="sub-screen"><ScreenBack onBack={()=>goBack('challenges')}/>
      <h1>FORMA 100%</h1><p role="status">{program.loading?'Загружаем программу…':'Не удалось открыть программу.'}</p>
      {!program.loading&&<button type="button" className="secondary-dark" onClick={()=>program.reload()}>Повторить загрузку</button>}</main>}
    {screen==='history'&&<History sessions={numberedSessions} onDelete={deleteSession} onUpdate={updateSession} onRepeat={repeatGymSession}/>}
    {screen.startsWith('history-')&&screen!=='steps-history'&&<History sessions={numberedSessions} onDelete={deleteSession} onUpdate={updateSession} onRepeat={repeatGymSession} filterType={screen.slice(8)}/>}
    {screen==='steps-history'&&<StepsHistoryV17 dailySteps={displayStepRows(dailySteps,pendingSteps)} stepsStatus={stepsStatus} stepsSyncing={stepsSyncing} diagnostics={stepsDiagnostics} onSync={()=>syncSteps(true,authSession,{fullHistory:true,reason:'manual'})} onSettings={()=>Health.openHealthConnectSettings().catch(()=>setStepsStatus('error'))} onBack={()=>goBack('home')}/>}
    {screen==='stats'&&<StatisticsV17 desktop={desktop} userId={userId} onProfile={()=>navigate('profile')} sessions={numberedSessions} dailySteps={dailySteps} profile={profile} memberCount={members.length} onOpenMembers={()=>navigate('members')} onOpenHistory={type=>navigate('history-'+type)} onOpenSteps={()=>navigate('steps-history')}/>}
    {screen==='members'&&<MembersV17 members={members} membersKnown={membersKnown} networkStatus={networkStatus} profile={profile} previousTop5={previousTop5}/>}
    {screen==='feed'&&<FeedScreen key={userId} userId={userId} appUpdate={appUpdate}/>}
    {screen==='add-training'&&<AddTraining dateKey={draftDateKey} setDateKey={setDraftDateKey} onProposal={sendProposal} onBack={()=>goBack('home')} onChoose={chooseType} favoriteIds={favoriteIds} onFavorite={toggleFavorite}/>}
    {screen==='gym'&&<GymTraining userId={authSession.user.id} onTrainerWorkout={()=>navigate('coach-workout')} onApplySplit={days=>requestTemplateChange(monthlyTemplates(todayMoscow(),days))} sessions={numberedSessions} gymTemplates={gymTemplates} onSaveTemplate={saveTemplate} onBack={()=>goBack('add-training')} onHistory={()=>navigate('gym-history')} onSave={saveSession} onTrainerRequest={requestTrainer}/>}
    {screen==='gym-history'&&<GymHistory onRepeat={repeatGymSession} sessions={numberedSessions.filter(s=>s.type==='gym'&&isHistorySession(s))} onBack={()=>goBack('gym')}/>}
    {gymTemplateChange&&<div className="modal-backdrop"><section className="glass-card gym-template-dialog" role="dialog" aria-modal="true" aria-labelledby="gym-template-dialog-title">
      <h2 id="gym-template-dialog-title">{gymTemplateChange.slots.length?'Заменить программу?':'Обновление программы'}</h2>
      {!!gymTemplateChange.slots.length&&<p>Будут изменены заполненные вкладки {gymTemplateChange.slots.join(', ')}. История и незавершённые черновики сохранятся.</p>}
      {gymTemplateError&&<p className="error-line" role="alert">{gymTemplateError}</p>}
      <div><button type="button" className="secondary-dark" disabled={gymTemplateSaving} onClick={()=>setGymTemplateChange(null)}>Отмена</button>
      <button type="button" className="gradient-button" disabled={gymTemplateSaving} onClick={()=>confirmTemplateChange(gymTemplateChange)}>{gymTemplateSaving?'Сохраняем…':gymTemplateChange.slots.length?'Заменить':'Повторить'}</button></div>
    </section></div>}
    {screen==='outdoor'&&<OutdoorTraining userId={userId} dateKey={draftDateKey} setDateKey={setDraftDateKey} sessions={numberedSessions} onBack={()=>goBack('add-training')} onSave={saveSession} onSaveExpedition={saveExpedition}/>}
    {screen==='crossfit'&&<CrossFitTraining dateKey={draftDateKey} setDateKey={setDraftDateKey} onBack={()=>goBack('add-training')} onSave={saveSession}/>}
    {screen==='workout'&&<WorkoutTraining dateKey={draftDateKey} setDateKey={setDraftDateKey} sessions={numberedSessions} onBack={()=>goBack('add-training')} onHistory={()=>navigate('workout-history')} onSave={saveSession}/>}
    {screen==='workout-history'&&<WorkoutHistory sessions={numberedSessions.filter(s=>s.type==='workout'&&isHistorySession(s))} onBack={()=>goBack('workout')}/>}
    {screen==='combat'&&<CombatTraining dateKey={draftDateKey} setDateKey={setDraftDateKey} sessions={numberedSessions} onBack={()=>goBack('add-training')} onHistory={()=>navigate('combat-history')} onSave={saveSession}/>}
    {screen==='combat-history'&&<CombatHistory sessions={numberedSessions.filter(s=>s.type==='combat'&&isHistorySession(s))} onBack={()=>goBack('combat')}/>}
    {screen==='hike'&&<HikeTraining dateKey={draftDateKey} setDateKey={setDraftDateKey} sessions={numberedSessions} onBack={()=>goBack('add-training')} onHistory={()=>navigate('hike-history')} onSave={saveSession}/>}
    {screen==='hike-history'&&<HikeHistory sessions={numberedSessions.filter(s=>s.type==='hike'&&isHistorySession(s))} onBack={()=>goBack('hike')}/>}
    {screen==='about'&&<AboutScreen appUpdate={appUpdate} onGuide={()=>navigate('guide')}/>}
    {screen==='guide'&&<GuideScreen onBack={()=>goBack('about')}/>}
    {screen==='profile'&&<ProfileScreen desktop={desktop} userId={userId} onPlanner={()=>navigate('planner')} onStats={()=>navigate('stats')} profile={profile} email={authSession.user.email} isBoss={isBoss} onBack={()=>goBack('home')} onNameChanged={data=>{setProfile(p=>({...p,name:data.name,name_changed_at:data.name_changed_at}));setMembers(rows=>rows.map(m=>m.id===authSession.user.id?{...m,name:data.name}:m));}} onWeightChanged={weight=>setProfile(p=>({...p,body_weight_kg:weight}))} onDeleted={()=>finishAccountDeletion(userId)} onAvatarChanged={data=>{setProfile(p=>({...p,...data}));setMembers(rows=>rows.map(m=>m.id===authSession.user.id?{...m,...data}:m));}}/>}
    {trainerOpen&&<TrainerModal onClose={()=>setTrainerOpen(false)} onWorkout={()=>{setTrainerOpen(false);navigate('coach-workout');}}/>}
    {screen==='coach-workout'&&<TrainerWorkout userId={authSession.user.id} onClose={()=>goBack('gym')} onSave={saveSession} onSync={syncGymOutbox}/>}
    {screen==='why'&&<WhyScreen onBack={()=>goBack('home')}/>}
    <FeedNotificationBridge userId={profile?.id} isBoss={isBoss} onOpenFeed={()=>navigate('feed')}/>
    {!desktop&&screen!=='coach-workout'&&screen!=='forma100'&&<BottomNav screen={screen} onNavigate={navigate}/>}
  </div>;
}

function BellGlyph(){return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>;}
function BottomNav({screen,onNavigate}){
  const homeScreens=['add-training','gym','gym-history','outdoor','bike','workout','workout-history','combat','combat-history','hike','hike-history','crossfit','why'];
  const active=homeScreens.includes(screen)?'home':(screen==='history'||screen.startsWith('history-')||screen==='steps-history'?'':screen);
  const items=[['home','⌂','Главная'],['feed','◉','Лента'],['challenges','◇','Челленджи'],['stats','▤','Статистика'],['members','♟','Участники'],['about','ⓘ','О приложении']];
  return <nav className="bottom-nav six forma-main-nav">
    {items.map(([key,icon,label])=><button key={key} className={active===key?'active':''} onClick={()=>onNavigate(key)}><span className="nav-icon" aria-hidden="true">{icon}</span><span className="nav-label">{label}</span></button>)}
  </nav>;
}

function Home({desktop,userId,updateUnread,onNavigate,onOpenProfile,schedule,sessions,profile,dailySteps,visibleSteps=dailySteps,expeditionDays,saveNotice,syncNotice,onSyncOffline,isBoss,adminNotifications,adminUnreadCount,adminWebPushActive,onToggleAdminWebPush,onTrainer,onMarkNotificationsRead,stepsStatus,stepsSyncing,onEnableSteps,onOpenSteps,onOpenFeed,selectedDateKey,setSelectedDateKey,onSavePlan,onDeletePlan,onProposal,onOpenWorkout,favoriteIds,onOpenFavorite,programDay,onOpenProgram}){
  const [pointsOpen,setPointsOpen]=useState(false);
  const [notificationsOpen,setNotificationsOpen]=useState(false);
  const [calendarOpen,setCalendarOpen]=useState(false);
  const [pointHistory,setPointHistory]=useState({userId:null,status:'idle',events:[]});
  const events=pointHistory.userId===userId?pointHistory.events:[];
  useEffect(()=>{
    if(!pointsOpen||!userId)return;
    const controller=new AbortController();
    setPointHistory(prev=>({userId,status:'loading',events:prev.userId===userId?prev.events:[]}));
    (async()=>{
      try{
        const {data,error}=await supabase.rpc('member_point_events',{p_user_id:userId,p_limit:10}).abortSignal(controller.signal);
        if(error)throw error;
        if(!controller.signal.aborted)setPointHistory({userId,status:'ready',events:Array.isArray(data)?data:[]});
      }catch{if(!controller.signal.aborted)setPointHistory(prev=>({...prev,status:'error'}));}
    })();
    return()=>controller.abort();
  },[pointsOpen,userId,profile?.points]);
  const unreadNotifications=adminUnreadCount;
  const [adminPermission,setAdminPermission]=useState('');
  const [adminPushBusy,setAdminPushBusy]=useState(false);
  const todayKey=localDateKey();
  const season=seasonMeta();
  const seasonProgress=Math.max(0,Math.min(100,(season.day/season.total)*100));
  const streakInfo=displayedStreakState(sessions,dailySteps,expeditionDays);
  const streak=streakInfo.day;
  const monthWorkouts=sessions.filter(s=>isQualifyingSession(s)&&s.date.slice(0,7)===todayKey.slice(0,7)).length;
  const stepHistory=[...(visibleSteps||[])].filter(x=>x.date<=todayKey).sort((a,b)=>b.date.localeCompare(a.date));
  const stepAverageSource=stepHistory.length>=30?stepHistory.slice(0,30):stepHistory;
  const averageSteps30=stepAverageSource.length?Math.round(stepAverageSource.reduce((sum,x)=>sum+Number(x.steps||0),0)/stepAverageSource.length):0;

  return <main className="main-screen home-no-scroll">
    {desktop?<DesktopDashboard userId={userId} profile={profile} schedule={schedule} sessions={sessions} dailySteps={dailySteps} today={todayKey} monthWorkouts={monthWorkouts} streak={streak} streakProvisional={streakInfo.provisional} season={season} programDay={programDay} onNavigate={onNavigate} onOpenWorkout={onOpenWorkout} onOpenPlan={date=>{setSelectedDateKey(date);onNavigate('planner');}} onPoints={()=>setPointsOpen(true)} onOpenSteps={onOpenSteps} onOpenFeed={onOpenFeed} onTrainer={onTrainer} notificationControl={<><FeedBell userId={userId} onOpen={onOpenFeed} icon={isBoss?'▤':'🔔'} updateUnread={updateUnread}/>{isBoss&&<button type="button" className="admin-bell" aria-label="Личные уведомления" onClick={async()=>{setNotificationsOpen(true);try{await onMarkNotificationsRead();}catch{}}}><BellGlyph/>{unreadNotifications>0&&<b>{unreadNotifications}</b>}</button>}</>} favoriteActions={ACTIVITIES.filter(a=>favoriteIds.includes(a.id)).map(a=>({...a,open:()=>onOpenFavorite(a.id)}))} syncNotice={syncNotice} onSyncOffline={onSyncOffline} saveNotice={saveNotice}/>:<>
    <header className="topbar home-topbar">
      <div className="home-notification-actions home-notifications-wide">
        <Brand compact/>
        <FeedBell userId={userId} onOpen={onOpenFeed} icon={isBoss?'▤':'🔔'} updateUnread={updateUnread}/>
        {isBoss&&<button type="button" className="admin-bell" onClick={async()=>{setNotificationsOpen(true);try{await onMarkNotificationsRead();}catch{}}} aria-label="Личные уведомления">
          <BellGlyph/>{unreadNotifications>0&&<b>{unreadNotifications}</b>}
        </button>}
      </div>
      <div className="home-brand-block">
        <button type="button" className="home-profile-link" onClick={onOpenProfile} aria-label="Мой профиль и настройки">
          <ProfileAvatar person={profile} className="home-profile-avatar"/>
          <span className="home-profile-copy"><small>Мой профиль</small><strong>{profile?.name||'Пользователь'}</strong></span>
          <span className="home-profile-arrow" aria-hidden="true">›</span>
        </button>
        <div className="season-title-row">
          <span>Сезон</span>
          <strong>{season.name.toUpperCase()}</strong>
          <i className="season-leaf-icon" aria-hidden="true"/>
        </div>
        <p className="season-motto">Движение. Дисциплина. Результат.</p>
      </div>

      <div className="score-wrap">
        <button className="score-card season-score-card" onClick={()=>setPointsOpen(true)}>
          <div className="score-main-row">
            <span className="score-star">★</span>
            <strong>Баллы: {profile?.points||0}</strong>
            <b>›</b>
          </div>
          <div className="score-day-row">
            <span>День {season.day} из {season.total}</span>
            <i className="season-leaf-icon small" aria-hidden="true"/>
          </div>
          <span className="season-progress-track"><i style={{width:`${seasonProgress}%`}}/></span>
        </button>
        <button type="button" className="home-calendar-date" aria-label="Календарь" aria-expanded={calendarOpen}
          aria-controls={calendarOpen?'home-calendar':undefined} onClick={()=>setCalendarOpen(open=>!open)}>
          {formatDate(selectedDateKey,{day:'numeric',month:'long'})} <span aria-hidden="true">{calendarOpen?'⌃':'⌄'}</span>
        </button>
        <small>{scoreHint(sessions,dailySteps,expeditionDays)}</small>
      </div>
    </header>


    <div className="home-quick-row">
      <section className="home-month-workouts" aria-label="Тренировки за месяц">
        <span className="home-month-glyph" aria-hidden="true">▥</span>
        <span><small>Тренировки за месяц</small><strong>{monthWorkouts}</strong><em>{formatDate(todayKey,{month:'long'})}</em></span>
      </section>
      <button
        className={`today-steps-chip ${stepsStatus}`}
        onClick={['permission','error'].includes(stepsStatus)?onEnableSteps:onOpenSteps}
        disabled={stepsSyncing}
      >
        <span className="steps-foot">👣</span>
        <span>
          <strong>{visibleSteps.find(x=>x.date===localDateKey())?.steps?.toLocaleString('ru-RU')??(stepsSyncing?'Синхронизация…':'Нет данных')}</strong>
          <small>{
            visibleSteps.find(x=>x.date===localDateKey())?.pending_sync?'локально · ждёт синхронизации':stepsStatus==='ready'?(visibleSteps.find(x=>x.date===localDateKey())?.source==='android_step_counter'?'резервный системный источник':visibleSteps.find(x=>x.date===localDateKey())?.source==='manual_verified'?'проверенные данные':'системные шаги')
            :stepsStatus==='web'?'история из Android-приложения'
            :stepsStatus==='offline'?'сохранённые данные · нет связи':stepsStatus==='stale'?'проверить источник шагов'
            :stepsStatus==='unavailable'?'Нет системного источника шагов'
            :'Подключить автоматический шагомер'
          }</small>
          {averageSteps30>0&&<em>среднее: {averageSteps30.toLocaleString('ru-RU')} / день</em>}
        </span>
      </button>
    </div>

    {calendarOpen&&<DateWheelV17 schedule={schedule} dailySteps={dailySteps} selectedDateKey={selectedDateKey} setSelectedDateKey={setSelectedDateKey}/>}
    <StreakStrip streak={streak} state={streakInfo}/>

    <div className="home-favorite-grid" aria-label="Быстрый доступ">
      {ACTIVITIES.filter(activity=>favoriteIds.includes(activity.id)).map(activity=>
        <button type="button" key={activity.id} onClick={()=>onOpenFavorite(activity.id)}>
          <img src={HOME_ACTIVITY_PHOTOS[activity.id]} alt=""/>
          <span>{activity.label}</span>
        </button>)}
      {programDay>0&&programDay<=forma100Days&&<button type="button" onClick={onOpenProgram}>
        <span>FORMA 100% <small>День {programDay} из {forma100Days}</small></span>
      </button>}
    </div>
    <button className="gradient-button workout-cta" onClick={onOpenWorkout}><span>＋</span>Добавить тренировку<b>›</b></button>
    {syncNotice&&<button type="button" className="offline-sync-notice" onClick={onSyncOffline} role="status">{syncNotice} · обновить</button>}
    {saveNotice&&!syncNotice&&<div className="save-toast">✓ {saveNotice}</div>}</>}

    {notificationsOpen&&<div className="modal-backdrop" onClick={()=>setNotificationsOpen(false)}>
      <section className="admin-notifications-modal" onClick={e=>e.stopPropagation()}>
        <header>
          <div><small>Босс</small><h2>Уведомления</h2></div>
          <button onClick={()=>setNotificationsOpen(false)}>×</button>
        </header>
        {!adminNotifications.length&&<div className="empty-state compact-empty">Новых событий пока нет.</div>}
        <button className="secondary-dark" onClick={()=>{setNotificationsOpen(false);onTrainer();}}>Заявки и доступ к тренеру</button>
        <button className="secondary-dark" disabled={adminPushBusy} onClick={async()=>{setAdminPushBusy(true);setAdminPermission('');try{setAdminPermission(await onToggleAdminWebPush());}catch{setAdminPermission('Не удалось подключить фоновые уведомления. Открой FORMA в Chrome на Android и разреши уведомления.');}finally{setAdminPushBusy(false);}}}>{adminPushBusy?'Подключение…':adminWebPushActive?'Отключить фоновые уведомления':'Включить фоновые уведомления'}</button>
        {adminWebPushActive&&<>
          <small role="status">Web Push подключён к этой сессии браузера</small>
          <button type="button" className="secondary-dark" disabled={adminPushBusy} onClick={async()=>{setAdminPushBusy(true);setAdminPermission('');try{setAdminPermission(await onToggleAdminWebPush(true));}catch{setAdminPermission('Не удалось отправить тестовое уведомление.');}finally{setAdminPushBusy(false);}}}>Отправить тестовый push</button>
        </>}
        {adminPermission&&<small role="status">{adminPermission}</small>}
        <div className="admin-notification-list">
          {adminNotifications.map(n=><article key={n.id} className={!n.read_at?'unread':''}>
            <span className="admin-notification-icon">{n.type==='trainer_request'?'♟':n.type==='forma100_request'?'100%':'👤'}</span>
            <div>
              <strong>{n.title}</strong>
              <small>{n.member_name||'Пользователь'}{n.member_email?' · '+n.member_email:''}</small>
              <em>{new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(n.created_at))}</em>
            </div>
          </article>)}
        </div>
      </section>
    </div>}

    {pointsOpen&&<div className="modal-backdrop" onClick={()=>setPointsOpen(false)}>
      <section className="points-modal" onClick={e=>e.stopPropagation()}>
        <header><div><small>Сезон {season.name}</small><h2>История баллов</h2></div><button onClick={()=>setPointsOpen(false)}>×</button></header>
        {pointHistory.status==='loading'&&<div className="empty-state compact-empty">Обновляем начисления…</div>}
        {pointHistory.status==='error'&&<div className="empty-state compact-empty">{events.length?'Показаны последние полученные начисления.':'Не удалось получить начисления с сервера.'}</div>}
        {pointHistory.status==='ready'&&!events.length&&<div className="empty-state compact-empty">Начислений в этом сезоне пока нет.</div>}
        <div className="points-events">{events.map((event,index)=><article key={event.event_date+'-'+index}>
          <div><strong>{formatDate(event.event_date,{day:'numeric',month:'long'})}</strong><small>{event.reason}</small></div>
          <b className={event.delta>=0?'plus':'minus'}>{event.delta>=0?'+':''}{event.delta}</b>
        </article>)}</div>
      </section>
    </div>}
  </main>;
}

function StreakStrip({streak=0,state=null}){
  if(state?.isRecovery){
    return <section className="streak-recovery-card"><small>{state.closedSeries?'СЕРИЯ №'+state.closedSeries+' ЗАКРЫТА':'СЕРИЯ ЗАКРЫТА'}{state.provisional?' · ждёт синхронизации':''}</small><strong>Отличная работа.</strong><p>Сегодня — восстановление. Отдыхай.</p></section>;
  }
  const filled=Math.min(Math.max(Number(streak)||0,0),6);
  return <section className="streak-strip"><div className="streak-caption"><strong>Серия</strong><span>{state?.provisional?streak+' из 6 · ждёт синхронизации':streak?(state?.activeToday?streak+' из 6':'Сегодня день '+Math.min(streak+1,6)+' из 6'):'начни сегодня'}</span></div><div className="streak-dots">{[0,1,2,3,4,5].map(i=><div className="streak-step" key={i}><span className={i<filled?'filled':''}>{i<filled?'✓':''}</span><small>{i===0?'старт':'+'+i}</small></div>)}</div></section>;
}
function WhyScreen({onBack}){
  return <main className="sub-screen why-screen">
    <ScreenBack onBack={onBack} title="О чём это приложение"/>

    <section className="why-intro glass-card">
      <BrandWordmark as="span" className="why-kicker"/>
      <h1>Не про идеальные тренировки.<br/>Про то, чтобы чаще двигаться.</h1>
      <p>Неважно, что именно ты делаешь: идёшь в зал, катаешься на велосипеде, гуляешь, занимаешься на турниках или уходишь в поход. Всё это — активность.</p>
    </section>

    <div className="why-flow">
      <section>
        <h2>Сделал что-то активное — зафиксируй это</h2>
        <p>Со временем ты начинаешь видеть не отдельные тренировки, а картину целиком: как часто двигаешься, сколько уже сделал, где выпал из ритма и насколько стал активнее за месяц, полгода или год.</p>
      </section>

      <section>
        <h2>Баллы — не оценка твоей физической формы</h2>
        <p>Они показывают регулярность. За активность начисляются баллы, стабильность поощряется, а длинные паузы постепенно снижают рейтинг.</p>
        <blockquote>Лучше регулярно делать хоть что-то, чем раз в месяц совершать спортивный подвиг.</blockquote>
      </section>

      <section>
        <h2>Здесь засчитывается разная жизнь</h2>
        <p>Сегодня велосипед. Завтра прогулка. Через день тренажёрка. На выходных поход. Для «Формы» важнее не вид спорта, а то, что ты продолжаешь двигаться.</p>
      </section>

      <section>
        <h2>Статистика нужна не для отчёта</h2>
        <p>Через несколько недель уже трудно вспомнить, сколько ты действительно тренировался, ходил или проехал. «Форма» сохраняет это и показывает реальную картину.</p>
        <blockquote>«Ого. А я вообще-то нормально двигаюсь» — или наоборот: «Что-то я выпал». И оба вывода полезны.</blockquote>
      </section>

      <section>
        <h2>Рейтинг — немного игры</h2>
        <p>Сезонный рейтинг добавляет азарт: можно догонять друзей, удерживать своё место или просто закончить новый сезон лучше прошлого. Каждый сезон — новый старт.</p>
      </section>

      <section>
        <h2>Планы не считаются результатом</h2>
        <p>Тренировку можно запланировать заранее, но в статистику и рейтинг попадает только то, что реально состоялось.</p>
      </section>
    </div>

    <section className="why-final">
      <span>Главная идея</span>
      <h2>Не нужно перестраивать жизнь вокруг приложения.</h2>
      <p>Живи как обычно. Просто замечай свою активность и сохраняй её.</p>
      <strong>Главная цель — самому двигаться чуть больше, чем раньше.</strong>
    </section>
  </main>;
}

function AdminUsersPanel(){
  const [open,setOpen]=useState(false);
  const [users,setUsers]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [deleting,setDeleting]=useState('');

  async function load(){
    setLoading(true);setError('');
    try{
      const {data,error:fnError}=await supabase.functions.invoke('admin-users',{body:{action:'list'}});
      if(fnError)throw fnError;
      if(data?.error)throw new Error(data.error);
      setUsers(data?.users||[]);
    }catch(err){setError(err.message||'Не удалось загрузить пользователей.');}
    finally{setLoading(false);}
  }

  async function toggle(){
    const next=!open;setOpen(next);
    if(next&&!users.length)await load();
  }

  async function remove(user){
    if(user.is_owner)return;
    if(!window.confirm('Удалить аккаунт '+(user.name||user.email)+'? Это удалит пользователя и связанные с ним данные Forma. Отменить это действие нельзя.'))return;
    setDeleting(user.id);setError('');
    try{
      const {data,error:fnError}=await supabase.functions.invoke('admin-users',{body:{action:'delete',user_id:user.id}});
      if(fnError)throw fnError;
      if(data?.error)throw new Error(data.error);
      setUsers(rows=>rows.filter(x=>x.id!==user.id));
    }catch(err){setError(err.message||'Не удалось удалить пользователя.');}
    finally{setDeleting('');}
  }

  return <section className="glass-card admin-users-card">
    <button type="button" className="admin-users-toggle" onClick={toggle}><span><small>Админка</small><strong>Пользователи и почта</strong></span><b>{open?'⌃':'⌄'}</b></button>
    {open&&<div className="admin-users-body">
      <header><span>{users.length} аккаунтов</span><button type="button" onClick={load} disabled={loading}>{loading?'Обновляю…':'Обновить'}</button></header>
      {error&&<p className="error-line">{error}</p>}
      {loading&&!users.length&&<p className="soft-text">Загружаю пользователей…</p>}
      <div className="admin-users-list">{users.map(user=><article key={user.id} className={user.email_confirmed_at?'confirmed':'unconfirmed'}>
        <div className="admin-user-main"><strong>{user.name||'Без имени'}</strong><span>{user.email||'Почта не указана'}</span><small>{user.email_confirmed_at?'Почта подтверждена':'Почта НЕ подтверждена'}{user.last_sign_in_at?' · вход '+new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(user.last_sign_in_at)):' · ещё не входил'}</small></div>
        {user.is_owner?<em>Владелец</em>:<button type="button" className="admin-delete-user" disabled={deleting===user.id} onClick={()=>remove(user)}>{deleting===user.id?'Удаляю…':'Удалить'}</button>}
      </article>)}</div>
    </div>}
  </section>;
}

function ProfileScreen({desktop,userId,onPlanner,onStats,profile,email,isBoss,onBack,onNameChanged,onWeightChanged,onAvatarChanged,onDeleted}){
 const [weight,setWeight]=useState(profile?.body_weight_kg==null?'':String(profile.body_weight_kg));
 const [weightNotice,setWeightNotice]=useState(''),[password,setPassword]=useState(''),[passwordNotice,setPasswordNotice]=useState('');
 async function saveWeight(e){e.preventDefault();const value=Number(String(weight).replace(',','.'));if(!Number.isFinite(value)||value<20||value>400){setWeightNotice('Укажи вес от 20 до 400 кг.');return;}
 const {error}=await supabase.rpc('set_body_weight_kg',{p_weight:value});setWeightNotice(error?'Не удалось сохранить вес.':'Вес сохранён.');if(!error)onWeightChanged(value);}
 async function savePassword(e){e.preventDefault();if(password.length<8){setPasswordNotice('Минимум 8 символов.');return;}const {error}=await supabase.auth.updateUser({password});setPasswordNotice(error?'Не удалось сменить пароль.':'Пароль обновлён.');if(!error)setPassword('');}
 return <main className="tab-screen about-screen"><button className="back-button" onClick={onBack}>‹</button><h1>Мой профиль</h1>
 <div className="fd-profile-actions"><button type="button" className="secondary-dark" onClick={onPlanner}>План тренировок</button>{desktop&&<button type="button" className="secondary-dark" onClick={onStats}>Статистика</button>}</div>
 <ProfileAvatarEditor profile={profile} onChanged={onAvatarChanged}/>
 <ProfileName profile={profile} onChanged={onNameChanged}/>
 <FeedPrivacySettings key={userId} userId={userId}/><FollowingSettings userId={userId}/><p><PrivacyPolicyLink/></p>
 <section className="glass-card" style={{padding:16,marginBottom:12}}><h2>Контакты</h2><p>{email||'Почта не указана'}</p><small>Для изменения почты используйте подтверждение через настройки аккаунта.</small></section>
 <form className="glass-card" onSubmit={saveWeight} style={{padding:16,marginBottom:12}}><h2>Вес тела</h2><label>Собственный вес, кг <input type="number" min="20" max="400" step="0.1" value={weight} onChange={e=>setWeight(e.target.value)} style={{width:'100%',boxSizing:'border-box',padding:10}}/></label><button type="submit" className="secondary-button">Сохранить вес</button>{weightNotice&&<p role="status">{weightNotice}</p>}</form>
 <form className="glass-card" onSubmit={savePassword} style={{padding:16,marginBottom:12}}><h2>Безопасность</h2><label>Новый пароль <input type="password" autoComplete="new-password" minLength="8" value={password} onChange={e=>setPassword(e.target.value)}/></label><button type="submit" className="secondary-button">Сменить пароль</button>{passwordNotice&&<p role="status">{passwordNotice}</p>}</form>
 <section className="glass-card" style={{padding:16,marginBottom:12}}><h2>Подписки</h2><p>Информация о подписке тренера и доступных возможностях.</p></section>
 {desktop&&<><DesktopPersonalDetails userId={userId}/><DesktopNutrition userId={userId} profile={profile}/></>}
 {isBoss&&<><AdminUsersPanel/><AdminDiagnostics key={userId}/></>}
 {profile?.id&&profile.id===userId&&profile.id!==PROTECTED_FORMA_OWNER&&<DeleteAccount email={email} userId={profile.id} onDeleted={onDeleted}/>}
 </main>;
}
function GuideScreen({onBack}){
  const steps=[
    ['Главная','Выбери дату в календаре недели и нажми «Добавить активность». Баллы за сезон показаны сверху: они отражают регулярность, а не уровень формы.'],
    ['Силовые тренировки','Открой «Тренажёрка», выбери группу мышц и упражнения. Вводи подходы, повторы и вес — тоннаж считается сразу. Черновик сохраняется сам, итог фиксируется кнопкой «Сохранить тренировку».'],
    ['Активности с GPS','Выбери вело, бег или поход и запусти запись. Маршрут рисуется по ходу движения. После завершения карту маршрута можно сохранить себе картинкой: кнопки «PNG» и «PNG без фона».'],
    ['Тренер по подписке','Нужен индивидуальный план? В «Тренажёрке» нажми «Заказать тренера». После оформления подписки тренировки от тренера появятся в разделе «Тренировка от тренера».'],
    ['Статистика и участники','В статистике видно неделю, месяц и год. В «Участниках» — рейтинг сезона: нажми на строку, чтобы увидеть, за что начислены баллы.']
  ];
  return <main className="sub-screen forma-guide">
    <ScreenBack onBack={onBack} title="Инструкция"/>
    <ol className="forma-guide-list" role="list">{steps.map(([t,d],i)=><li className="glass-card" key={t}><b className="forma-guide-number">{i+1}</b><div><strong>{t}</strong><p>{d}</p></div></li>)}</ol>
  </main>;
}
function AboutScreen({onGuide,appUpdate}){
  const [iosHelp,setIosHelp]=useState(false);

  function openAndroid(){
    if(Capacitor.getPlatform()==='android'&&appUpdate?.notice?.status==='incompatible')return;
    window.open(ANDROID_APK_URL,'_blank','noopener,noreferrer');
  }

  function openIos(){
    setIosHelp(true);
    window.open(IOS_INSTALL_URL,'_blank','noopener,noreferrer');
  }

  return <main className="tab-screen about-screen about-tab-screen">
    <h1>О приложении</h1>
    {!STORE_BUILD&&<section className="download-card glass-card compact-download" aria-label="Установка FORMA">
      <div>
        <button className="secondary-dark" onClick={openAndroid} disabled={Capacitor.getPlatform()==='android'&&appUpdate?.notice?.status==='incompatible'}>Скачать APK</button>
        {appUpdate?.notice?.status==='incompatible'&&<small>Текущая установка имеет другой ключ подписи. Не удаляй её.</small>}
        <button className="secondary-dark" onClick={openIos}>Установить на iPhone</button>
      </div>
      {iosHelp&&<div className="ios-install-help">
        <strong>На iPhone:</strong>
        <span>откройте ссылку в Safari → «Поделиться» → «На экран Домой» → «Добавить».</span>
      </div>}
    </section>}
    {STORE_BUILD?<section className="glass-card" style={{padding:16}}>Обновления этой версии устанавливаются через RuStore.</section>:<DirectUpdatePanel screen="about"/>}
    <p><PrivacyPolicyLink/></p>
    <section className="about-concept-hero glass-card">
      <BrandWordmark as="h2" className="about-wordmark"/>
      <p>Стань человеком, которым обещал себе стать.</p>
      <p>Записывай силовые и уличные тренировки, следи за шагами и прогрессом, участвуй в челленджах. В тренажёрке можно вести свою программу или выполнять план тренера.</p>
      <button className="secondary-dark" onClick={onGuide}>Инструкция</button>
    </section>
    <p className="about-version-label">Форма · версия {APP_VERSION}</p>

  </main>;
}

function DateWheel({schedule,dailySteps,selectedDateKey,setSelectedDateKey}){
  const selectedDate=dateFromKey(selectedDateKey);
  const activeMonday=mondayOf(selectedDate);
  const weekStarts=[addDays(activeMonday,-7),activeMonday,addDays(activeMonday,7)];
  const todayKey=localDateKey();
  const weekdayShort=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

  function chooseDate(key){
    setSelectedDateKey(key);
    navigator.vibrate?.(7);
  }

  return <section className="week-calendar-shell">
    <div className="week-columns">
      {weekStarts.map((weekStart,weekIndex)=>{
        const days=Array.from({length:7},(_,i)=>addDays(weekStart,i));
        const firstKey=localDateKey(days[0]);
        const lastKey=localDateKey(days[6]);

        return <article className={`week-column ${weekIndex===1?'active-week':'side-week'}`} key={firstKey}>
          <header>
            <span>{weekIndex===1?'Эта неделя':weekIndex===0?'Предыдущая':'Следующая'}</span>
            <small>{formatDate(firstKey,{day:'numeric',month:'short'})} — {formatDate(lastKey,{day:'numeric',month:'short'})}</small>
          </header>

          <div className="week-days">
            {days.map((date,i)=>{
              const key=localDateKey(date);
              const selected=key===selectedDateKey;
              const item=schedule[key];
              const trainingCompleted=item?.status==='completed';
              const stepsForDay=Number((dailySteps||[]).find(x=>x.date===key)?.steps||0);
              const stepsCompleted=!trainingCompleted&&stepsForDay>=15000;
              const displayType=trainingCompleted?item?.type:(stepsCompleted?'steps':item?.type);
              const meta=activityMeta(displayType);
              const completed=trainingCompleted||stepsCompleted;
              const today=key===todayKey;

              return <button
                type="button"
                key={key}
                className={`week-day ${selected?'selected':''} ${today?'today':''}`}
                onClick={()=>chooseDate(key)}
              >
                <span className="week-day-date">
                  <b>{weekdayShort[i]}</b>
                  <strong>{date.getDate()}</strong>
                </span>
                <span className={`week-day-activity ${meta?.accent||''}`}>
                  {meta?<ActivityGlyph type={displayType} className={meta.accent}/>:null}
                </span>
                <span className={`week-day-status ${completed?'completed':''}`}>{completed?'✓':''}</span>
              </button>;
            })}
          </div>
        </article>;
      })}
    </div>
  </section>;
}

function AddTraining({dateKey,setDateKey,onProposal,onBack,onChoose,favoriteIds,onFavorite}){
  const [favoriteHint,setFavoriteHint]=useState(null);
  useEffect(()=>{
    if(!favoriteHint)return;
    const timer=setTimeout(()=>setFavoriteHint(null),2400);
    return ()=>clearTimeout(timer);
  },[favoriteHint]);
  const [otherOpen,setOtherOpen]=useState(false);
  const [text,setText]=useState('');
  const [sent,setSent]=useState(false);

  async function submit(){
    if(!text.trim())return;
    await onProposal(text.trim());
    setText('');setSent(true);
  }

  return <main className="sub-screen add-training-screen">
    <ScreenBack onBack={onBack}/>
    <p className="eyebrow-dark">Новая запись</p>
    <h1>Добавить тренировку</h1>

    <label className="date-control add-date-compact">
      <span>Дата</span>
      <input type="date" value={dateKey} onChange={e=>setDateKey(e.target.value)}/>
    </label>

    <div className="activity-grid add-grid compact-activity-grid">
      {ACTIVITIES.map(a=>{
        const isFavorite=favoriteIds.includes(a.id);
        const label=isFavorite?'Убрать из избранного':'Добавить в избранное';
        return <div key={a.id} className="activity-favorite-wrap">
          <button type="button" aria-label={a.label} className={`activity-choice ${a.accent} has-photo approved-photo-card`} onClick={()=>onChoose(a.id)}>
            <img className="forma-card-image approved-card-image" src={APPROVED_PICKER_CARDS[a.id]} alt="" aria-hidden="true" draggable="false" onError={e=>{e.currentTarget.hidden=true;e.currentTarget.parentElement.classList.add('approved-image-failed');}}/>
            <strong className="approved-card-fallback" aria-hidden="true">{a.label}</strong>
          </button>
          <button type="button" className="activity-favorite" aria-label={label+' · '+a.label} aria-pressed={isFavorite} title={label}
            onClick={()=>{onFavorite(a.id);setFavoriteHint({id:a.id,label:isFavorite?'Убрано из избранного':'Добавлено в избранное'});}}>
            <span aria-hidden="true">{isFavorite?'★':'☆'}</span>
          </button>
          {favoriteHint?.id===a.id&&<small className="activity-favorite-tip" role="status">{favoriteHint.label}</small>}
        </div>;
      })}
      <button type="button" className="activity-choice other-choice approved-other-choice" onClick={()=>{setOtherOpen(true);setSent(false);}}>
        <strong>Другое</strong>
      </button>
    </div>

    {otherOpen&&<div className="modal-backdrop" onClick={()=>setOtherOpen(false)}>
      <section className="other-modal glass-card" onClick={e=>e.stopPropagation()}>
        <header><h2>Предложить активность</h2><button onClick={()=>setOtherOpen(false)}>×</button></header>
        <label className="dark-field"><span>Название активности</span><input value={text} onChange={e=>{setText(e.target.value);setSent(false);}} placeholder="Например: плавание" autoFocus/></label>
        <button className="secondary-dark" onClick={submit}>Отправить на модерацию</button>
        {sent&&<p className="success-line">Отправлено админу на согласование.</p>}
      </section>
    </div>}
  </main>;
}

function ScreenBack({onBack,title}){
  return <div className="screen-back-row">
    <button className="back-button" type="button" aria-label="Назад" onClick={onBack}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M10.5 3 5.5 8l5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
    {title&&<strong>{title}</strong>}
  </div>;
}

function GymHistory({sessions,onBack,onRepeat}){
  const ordered=[...sessions].sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const [openId,setOpenId]=useState(ordered[0]?.id||null);

  return <main className="sub-screen">
    <ScreenBack onBack={onBack} title="Предыдущие тренировки"/>
    {!ordered.length&&<div className="empty-state">Сохранённых тренировок пока нет.</div>}
    <div className="accordion-list">{ordered.map(s=>{
      const open=s.id===openId;
      const group=GYM_GROUPS.find(g=>g.id===s.gymGroup);
      return <article className={`history-accordion ${open?'open':''}`} key={s.id}>
        <button className="accordion-title" onClick={()=>setOpenId(open?null:s.id)}>
          <span className="accordion-icon">{group?.icon||'🏋︎'}</span>
          <span><strong>Тренировка №{s.displayNumber||'—'} · {s.coach_plan_id?'От тренера':group?.label||'Тренажёрка'}</strong><small>{formatDate(s.date,{day:'numeric',month:'long',year:'numeric'})}</small></span>
          <b>{open?'⌃':'⌄'}</b>
        </button>
        {open&&<div className="accordion-body">
          {s.gymGroup==='custom'
            ?<ReadonlyExerciseBlock title="Упражнения" rows={s.baseRows||[]}/>
            :<><ReadonlyExerciseBlock title="База" rows={s.baseRows||[]}/><ReadonlyExerciseBlock title="Доп" rows={s.extraRows||[]}/></>}
          <div className="history-tonnage">Тоннаж: <strong>{formatKg(workoutTonnage(s.baseRows||[],s.extraRows||[]))} кг</strong></div><button type="button" className="secondary-dark gym-repeat-button" onClick={()=>onRepeat(s)}>Повторить тренировку</button>
        </div>}
      </article>;
    })}</div>
  </main>;
}

function ReadonlyExerciseBlock({title,rows}){
  const visible=rows.filter(r=>r.exercise);
  if(!visible.length)return null;

  return <section className="readonly-block">
    <h3>{title}</h3>
    <div className="readonly-head"><span>Упражнение</span><span>Подх.</span><span>Повт.</span><span>Вес</span></div>
    {visible.map((r,i)=><div className="readonly-row-wrap" key={i}>
      <div className="readonly-row"><span>{r.exercise}</span><span>{r.sets||'—'}</span><span>{r.approaches?'—':r.reps||'—'}</span><span>{r.approaches?'—':`${r.weight||'—'} кг`}</span></div>

      {r.approaches?.map((approach,index)=><div className="readonly-comment" key={index}>Подход {index+1} · {approach.reps} повт. · {approach.weight} кг</div>)}
      {r.weightBasis==='per_hand'&&<div className="readonly-comment">Вес указан на одну руку; выполнено с обеих сторон.</div>}


      {r.comment&&<div className="readonly-comment">▤ {r.comment}</div>}
    </div>)}
  </section>;
}
function WorkoutTraining({dateKey,setDateKey,sessions,onBack,onHistory,onSave}){
  const [text,setText]=useState('');
  const [saving,setSaving]=useState(false);
  const count=sessions.filter(s=>s.type==='workout'&&isQualifyingSession(s)).length;

  async function save(){
    if(!text.trim())return;
    setSaving(true);
    try{
      await onSave({
        type:'workout',
        date:dateKey,
        title:'Воркаут',
        workoutText:text.trim(),
      });
    }finally{
      setSaving(false);
    }
  }

  return <main className="sub-screen workout-training-screen">
    <ScreenBack onBack={onBack} title="Воркаут"/>

    <section className="metric-hero">
      <ActivityGlyph type="workout" className="coral"/>
      <div><small>Всего воркаутов</small><strong>{count}</strong></div>
    </section>

    <section className="glass-card simple-form workout-form">
      <label className="date-control embedded"><span>Дата</span><input type="date" value={dateKey} onChange={e=>setDateKey(e.target.value)}/></label>
      <label className="dark-field workout-description-field">
        <span>Опиши свою тренировку</span>
        <textarea value={text} onChange={e=>setText(e.target.value)} placeholder="Например: подтягивания 5×10, брусья 4×15, пресс..." rows={7}/>
      </label>
      <button className="gradient-button save-simple" onClick={save} disabled={saving||!text.trim()}>
        {saving?'Сохраняю…':isFuture(dateKey)?'Запланировать':'Сохранить тренировку'}
      </button>
    </section>

    <button className="previous-button workout-history-button" onClick={onHistory}><span>◴</span>Предыдущие тренировки<b>›</b></button>
  </main>;
}

function WorkoutHistory({sessions,onBack}){
  const ordered=[...sessions].sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const [openId,setOpenId]=useState(ordered[0]?.id||null);

  return <main className="sub-screen">
    <ScreenBack onBack={onBack} title="Предыдущие воркауты"/>
    {!ordered.length&&<div className="empty-state">Сохранённых воркаутов пока нет.</div>}
    <div className="accordion-list">{ordered.map(s=>{
      const open=s.id===openId;
      return <article className={`history-accordion ${open?'open':''}`} key={s.id}>
        <button className="accordion-title" onClick={()=>setOpenId(open?null:s.id)}>
          <span className="accordion-icon"><ActivityGlyph type="workout" className="coral"/></span>
          <span><strong>Тренировка №{s.displayNumber||'—'}</strong><small>{formatDate(s.date,{day:'numeric',month:'long',year:'numeric'})}</small></span>
          <b>{open?'⌃':'⌄'}</b>
        </button>
        {open&&<div className="accordion-body workout-history-text">{s.workoutText||'Описание не сохранено.'}</div>}
      </article>;
    })}</div>
  </main>;
}

function CombatTraining({dateKey,setDateKey,sessions,onBack,onHistory,onSave}){
  const [combatType,setCombatType]=useState('');
  const [saving,setSaving]=useState(false);
  const count=sessions.filter(s=>s.type==='combat'&&isQualifyingSession(s)).length;
  const suggestions=['Бокс','ММА','Борьба','Самбо','Дзюдо','BJJ','Кикбоксинг','Муай-тай','Карате','Тхэквондо'];

  async function save(){
    if(!combatType.trim())return;
    setSaving(true);
    try{
      await onSave({
        type:'combat',
        date:dateKey,
        title:combatType.trim(),
        combatType:combatType.trim(),
      });
    }finally{
      setSaving(false);
    }
  }

  return <main className="sub-screen combat-training-screen">
    <ScreenBack onBack={onBack} title="Единоборства"/>

    <section className="metric-hero combat-metric-hero">
      <ActivityGlyph type="combat" className="combat"/>
      <div><small>Всего тренировок</small><strong>{count}</strong></div>
    </section>

    <section className="glass-card simple-form combat-form">
      <label className="date-control embedded"><span>Дата</span><input type="date" value={dateKey} onChange={e=>setDateKey(e.target.value)}/></label>
      <label className="dark-field">
        <span>Вид единоборства</span>
        <input list="combat-types" value={combatType} onChange={e=>setCombatType(e.target.value)} placeholder="Например: бокс"/>
        <datalist id="combat-types">{suggestions.map(x=><option value={x} key={x}/>)}</datalist>
      </label>
      <button className="gradient-button save-simple" onClick={save} disabled={saving||!combatType.trim()}>
        {saving?'Сохраняю…':isFuture(dateKey)?'Запланировать':'Сохранить тренировку'}
      </button>
    </section>

    <button className="previous-button workout-history-button" onClick={onHistory}><span>◴</span>Предыдущие тренировки<b>›</b></button>
  </main>;
}

function CombatHistory({sessions,onBack}){
  const ordered=[...sessions].sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const [openId,setOpenId]=useState(ordered[0]?.id||null);

  return <main className="sub-screen">
    <ScreenBack onBack={onBack} title="История единоборств"/>
    {!ordered.length&&<div className="empty-state">Сохранённых тренировок пока нет.</div>}
    <div className="accordion-list">{ordered.map(s=>{
      const open=s.id===openId;
      return <article className={`history-accordion ${open?'open':''}`} key={s.id}>
        <button className="accordion-title" onClick={()=>setOpenId(open?null:s.id)}>
          <span className="accordion-icon combat">🥊</span>
          <span><strong>Тренировка №{s.displayNumber||'—'}</strong><small>{formatDate(s.date,{day:'numeric',month:'long',year:'numeric'})}</small></span>
          <b>{open?'⌃':'⌄'}</b>
        </button>
        {open&&<div className="accordion-body combat-history-detail"><strong>{s.combatType||s.title||'Единоборства'}</strong></div>}
      </article>;
    })}</div>
  </main>;
}

function HikeTraining({dateKey,setDateKey,sessions,onBack,onHistory,onSave}){
  const [name,setName]=useState('');
  const [days,setDays]=useState('1');
  const [distance,setDistance]=useState('');
  const [saving,setSaving]=useState(false);

  const list=sessions.filter(s=>s.type==='hike'&&isHistorySession(s));
  const totalDays=list.reduce((sum,s)=>sum+Math.max(Number(s.hikeDays)||1,1),0);
  const totalDistance=list.reduce((sum,s)=>sum+(Number(s.hikeDistance)||0),0);

  async function save(){
    if(!name.trim())return;
    setSaving(true);
    try{
      await onSave({
        type:'hike',
        date:dateKey,
        title:name.trim(),
        hikeDays:Math.max(Number(days)||1,1),
        hikeDistance:Math.max(Number(distance)||0,0),
      });
    }finally{
      setSaving(false);
    }
  }

  return <main className="sub-screen hike-training-screen">
    <ScreenBack onBack={onBack} title="ПВД / Поход"/>
    <section className="metric-hero hike-metric-hero">
      <ActivityGlyph type="hike" className="hike"/>
      <div><small>Всего походов</small><strong>{list.length}</strong><em>{totalDays} дн. · {totalDistance.toLocaleString('ru-RU')} км</em></div>
    </section>

    <section className="glass-card simple-form hike-form">
      <label className="date-control embedded"><span>Дата начала</span><input type="date" value={dateKey} onChange={e=>setDateKey(e.target.value)}/></label>
      <label className="dark-field"><span>Название похода</span><input value={name} onChange={e=>setName(e.target.value)} placeholder="Например: Ачишхо" required/></label>
      <div className="hike-fields">
        <label className="dark-field"><span>Количество дней</span><input inputMode="numeric" type="number" min="1" value={days} onChange={e=>setDays(e.target.value)} placeholder="1"/></label>
        <label className="dark-field"><span>Расстояние, км</span><input inputMode="decimal" type="number" min="0" step="0.1" value={distance} onChange={e=>setDistance(e.target.value)} placeholder="18"/></label>
      </div>
      <small className="hike-points-note">Ручная запись сохранится в истории. Для зачёта каждого дня многодневного похода используй офлайн-GPS с контрольными точками.</small>
      <button className="gradient-button save-simple" onClick={save} disabled={saving||!name.trim()}>
        {saving?'Сохраняю…':isFuture(dateKey)?'Запланировать поход':'Сохранить поход'}
      </button>
    </section>

    <button className="previous-button workout-history-button" onClick={onHistory}><span>◴</span>Предыдущие походы<b>›</b></button>
  </main>;
}

function HikeHistory({sessions,onBack}){
  const ordered=[...sessions].sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const [openId,setOpenId]=useState(ordered[0]?.id||null);

  return <main className="sub-screen">
    <ScreenBack onBack={onBack} title="Предыдущие ПВД / походы"/>
    {!ordered.length&&<div className="empty-state">Сохранённых походов пока нет.</div>}
    <div className="accordion-list">{ordered.map(s=>{
      const open=s.id===openId;
      return <article className={`history-accordion ${open?'open':''}`} key={s.id}>
        <button className="accordion-title" onClick={()=>setOpenId(open?null:s.id)}>
          <span className="accordion-icon"><ActivityGlyph type="hike" className="hike"/></span>
          <span><strong>{s.displayNumber?`Тренировка №${s.displayNumber} · `:''}{s.title||'Поход'}</strong><small>{formatDate(s.date,{day:'numeric',month:'long',year:'numeric'})}</small></span>
          <b>{open?'⌃':'⌄'}</b>
        </button>
        {open&&<div className="accordion-body hike-history-detail">
          <strong>{s.title||'Поход'}</strong>
          <span>{Math.max(Number(s.hikeDays)||1,1)} дн.</span>
          <span>{Number(s.hikeDistance||0).toLocaleString('ru-RU')} км</span>
          <small>Баллы за дни: +{5*Math.max(Number(s.hikeDays)||1,1)}</small>
        </div>}
      </article>;
    })}</div>
  </main>;
}

function HikeStats({count,days,distance}){
  return <article className="stat-card hike hike-stat-card">
    <span className="stat-icon"><ActivityGlyph type="hike" className="hike"/></span>
    <div className="hike-stat-copy"><small>Походы</small>
    <div className="hike-stat-values">
      <span><strong>{count.toLocaleString('ru-RU')}</strong><em>походов</em></span>
      <span><strong>{days.toLocaleString('ru-RU')}</strong><em>дней</em></span>
      <span><strong>{Number(distance||0).toLocaleString('ru-RU')}</strong><em>км</em></span>
    </div></div>
  </article>;
}

function RouteSketch({points=[]}){
  const plot=routePlot(points,100,60,5);
  return <div className="route-sketch"><svg viewBox="0 0 100 60" role="img" aria-label="Схема маршрута">
    {plot.slice(1).map((p,i)=>p.breakBefore?null:<line key={i} className={p.segment==='transport'?'transport':''} x1={plot[i].x} y1={plot[i].y} x2={p.x} y2={p.y} vectorEffect="non-scaling-stroke"/>)}
    {plot.length>0&&<circle className="route-start" cx={plot[0].x} cy={plot[0].y} r="2.4"/>}
    {plot.length>1&&<circle className="route-finish" cx={plot[plot.length-1].x} cy={plot[plot.length-1].y} r="2.4"/>}
  </svg></div>;
}
function RouteFullscreen({session,onClose}){
  const type=session.type||session.mode||'bike',points=session.routePoints||session.points||[],meta=activityMeta(type)||OUTDOOR_MODES[0];
  const [msg,setMsg]=useState('');
  async function exp(transparent){try{setMsg(await exportRoutePng(session,type,session.date||localDateKey(),transparent));}catch(err){setMsg(err.message||'Не получилось сохранить PNG');}}
  return <div className={'route-fullscreen '+type}><button className="route-fullscreen-close" onClick={onClose}>×</button><div className="route-fullscreen-inner"><header><small>Форма · {meta.label}</small><h2>{session.title||meta.label}</h2><span>{formatDate(session.date||localDateKey(),{day:'numeric',month:'long',year:'numeric'})}</span></header><RouteSketch points={points}/>{(type==='hike'||type==='flaneuring')&&Number((session.transportDistance??session.transport_distance)||0)>0&&<p className="route-legend"><i/> пешком <i className="transport"/> транспорт</p>}<div className="route-fullscreen-metrics">{routeMetrics(session,type).map(([label,value])=><span key={label}><small>{label}</small><strong>{value}</strong></span>)}</div><div className="route-export-actions"><button onClick={()=>exp(false)}>PNG</button><button onClick={()=>exp(true)}>PNG без фона</button></div>{msg&&<em>{msg}</em>}</div></div>;
}
function RouteResultCard({session,compact=false}){
  const [fullscreen,setFullscreen]=useState(false),[exportMsg,setExportMsg]=useState('');
  const type=session.type||session.mode||'bike',points=session.routePoints||session.points||[],meta=activityMeta(type)||OUTDOOR_MODES[0];
  const anomalyCount=Number(session.gpsFilteredPoints??session.filteredPoints)||0;
  const gapCount=Number(session.gpsDiscontinuities??session.discontinuities)||0;
  const gpsLabel=session.gpsVerified===false?'Ручная запись':session.trackingMode==='expedition'?'GPS · многодневный офлайн':session.trackingMode==='flaneuring_native'?(session.autoEnded?'GPS · завершено автоматически':'GPS · фланирование'):session.distanceCorrected?'GPS · километраж скорректирован':'GPS · подтверждено';
  async function exp(transparent){try{setExportMsg(await exportRoutePng(session,type,session.date||localDateKey(),transparent));}catch(err){setExportMsg(err.message||'Не получилось сохранить PNG');}}
  return <><section className={'route-result-card '+type+(compact?' compact':'')}><header><span>{meta.icon}</span><div><small>{gpsLabel}</small><strong>{session.title||meta.label}</strong></div></header>{points.length>1&&<button type="button" className="route-sketch-open" onClick={()=>setFullscreen(true)}><RouteSketch points={points}/><small>Нажмите, чтобы открыть маршрут на весь экран</small></button>}{(type==='hike'||type==='flaneuring')&&Number((session.transportDistance??session.transport_distance)||0)>0&&<p className="route-legend compact"><i/> пешком <i className="transport"/> транспорт</p>}{anomalyCount>0&&<p className="gps-protection-note">GPS-защита исключила {anomalyCount} аномальных GPS-точек{gapCount?' · разрывов '+gapCount:''}. Они не входят в дистанцию и среднюю скорость.</p>}<div className="route-metrics">{routeMetrics(session,type).map(([label,value])=><span key={label}><small>{label}</small><strong>{value}</strong></span>)}</div>{points.length>1&&<div className="route-export-actions compact-actions"><button type="button" onClick={()=>exp(false)}>PNG</button><button type="button" onClick={()=>exp(true)}>PNG без фона</button></div>}{exportMsg&&<em className="route-export-message">{exportMsg}</em>}</section>{fullscreen&&<RouteFullscreen session={session} onClose={()=>setFullscreen(false)}/>}</>;
}

const EXPEDITION_STORAGE_KEY='forma-expedition-v110';
function loadExpeditionDraft(){
  try{const raw=localStorage.getItem(EXPEDITION_STORAGE_KEY);return raw?JSON.parse(raw):null;}catch{return null;}
}
function persistExpeditionDraft(draft){
  try{if(draft)localStorage.setItem(EXPEDITION_STORAGE_KEY,JSON.stringify(draft));else localStorage.removeItem(EXPEDITION_STORAGE_KEY);}catch{}
}
function expeditionDays(points=[]){
  const prepared=classifyHikeRoute(sanitizeGpsPoints(points,'hike').points),map=new Map();
  prepared.forEach(p=>{const key=localDateKey(new Date(Number(p.t)||Date.now()));if(!map.has(key))map.set(key,{date:key,pointCount:0,distance:0});map.get(key).pointCount+=1;});
  for(let i=1;i<prepared.length;i++){
    const b=prepared[i],key=localDateKey(new Date(Number(b.t)||Date.now()));if(b.segment==='transport')continue;
    const row=map.get(key);if(row)row.distance+=haversineKm(prepared[i-1],b);
  }
  return [...map.values()].sort((x,y)=>x.date.localeCompare(y.date));
}

function OutdoorTraining({userId,dateKey,setDateKey,sessions,onBack,onSave,onSaveExpedition}){
  const initialDraft=loadExpeditionDraft();
  const [mode,setMode]=useState(initialDraft?'hike':'bike');
  const [manualOpen,setManualOpen]=useState(false);
  const [title,setTitle]=useState(initialDraft?.title||'');
  const [distance,setDistance]=useState('');
  const [tracking,setTracking]=useState(false);
  const [trackPoints,setTrackPoints]=useState(initialDraft?.points||[]);
  const [gpsMessage,setGpsMessage]=useState('');
  const [result,setResult]=useState(null);
  const [saving,setSaving]=useState(false);
  const [expedition,setExpedition]=useState(initialDraft);
  const [flaneuringState,setFlaneuringState]=useState(null);
  const watchRef=useRef(null),pointsRef=useRef(initialDraft?.points||[]),startedRef=useRef(initialDraft?.startedAt||null);
  const meta=OUTDOOR_MODES.find(x=>x.id===mode)||OUTDOOR_MODES[0];
  const history=sessions.filter(s=>s.type===mode&&isHistorySession(s));
  const distances=history.map(s=>Number(s.distance||(mode==='hike'?s.hikeDistance:0))||0);
  const totalDistance=distances.reduce((a,b)=>a+b,0),avgDistance=average(distances);
  const native=Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android';
  const live=useMemo(
    ()=>mode==='flaneuring'
      ?summarizeFlaneuringRoute(trackPoints,flaneuringState?.startedAt||startedRef.current,Date.now())
      :summarizeRoute(trackPoints,mode),
    [trackPoints,mode,flaneuringState?.startedAt]
  );

  useEffect(()=>()=>{if(watchRef.current&&watchRef.current!=='flaneuring-native')BackgroundGeolocation.stop().catch(()=>{});},[]);

  useEffect(()=>{
    if(!native)return;
    let cancelled=false,timer=null;
    const inspect=async()=>{
      try{
        const state=await Flaneuring.status();
        if(cancelled)return;
        if(state?.active){
          setFlaneuringState(state);
          setMode('flaneuring');
          setTracking(true);
          watchRef.current='flaneuring-native';
          startedRef.current=Number(state.startedAt)||Date.now();
          pointsRef.current=Array.isArray(state.points)?state.points:[];
          setTrackPoints(pointsRef.current);
          return;
        }
        if(watchRef.current==='flaneuring-native'){
          setTracking(false);watchRef.current=null;
        }
        const completed=await Flaneuring.getCompleted();
        if(completed?.sessionId&&completed?.endedAt){
          const payload={...flaneuringPayload(completed),emitGpsFinish:true};
          setMode('flaneuring');setResult(payload);
          try{
            setSaving(true);
            await onSave(payload);
            await Flaneuring.clearCompleted({sessionId:completed.sessionId});
          }catch(err){
            console.warn('Forma flaneuring foreground autosave failed',err);
            setGpsMessage('Фланирование завершено и сохранено на телефоне. Синхронизируем при появлении интернета.');
          }finally{setSaving(false);}
        }
      }catch(err){console.warn('Forma flaneuring status failed',err);}
    };
    inspect();
    timer=setInterval(inspect,60000);
    return()=>{cancelled=true;if(timer)clearInterval(timer);};
  },[native]);

  function selectMode(next){
    if(tracking)return;
    setMode(next);setManualOpen(false);setResult(null);setGpsMessage('');setDistance('');
    if(!expedition)setTitle('');
  }

  function appendPoint(position,expeditionMode=false){
    if(!position)return;
    const point={
      lat:Number(position.latitude),lng:Number(position.longitude),
      t:Number(position.time)||Date.now(),
      accuracy:Number(position.accuracy)||null,
      speedKmh:Number(position.speed)>=0?Number(position.speed)*3.6:null,
      mocked:position.mocked===true||position.mock===true,
      altitude:Number.isFinite(Number(position.altitude))?Number(position.altitude):null,
      altitudeAccuracy:Number.isFinite(Number(position.altitudeAccuracy))?Number(position.altitudeAccuracy):null
    };
    if(!Number.isFinite(point.lat)||!Number.isFinite(point.lng)||!Number.isFinite(point.t))return;
    pointsRef.current=[...pointsRef.current,point];setTrackPoints(pointsRef.current);
    if(expeditionMode){
      const next={...(loadExpeditionDraft()||expedition||{}),active:true,startedAt:startedRef.current,title:title.trim()||'Многодневный поход',points:pointsRef.current};
      setExpedition(next);persistExpeditionDraft(next);
    }
  }

  async function stopGps(){
    const active=watchRef.current;watchRef.current=null;if(active)await BackgroundGeolocation.stop().catch(()=>{});setTracking(false);
    const summary=summarizeRoute(pointsRef.current,mode);
    if(summary.points.length<2||summary.distance<=0){setGpsMessage('Маршрут не записался. Внесите тренировку вручную.');setManualOpen(true);return;}
    const finishedAt=new Date().toISOString();
    const resultData={draftId:crypto.randomUUID(),...summary,type:mode,mode,title:title.trim()||meta.label,date:localDateKey(),routePoints:compactRoutePoints(summary.points),movingDuration:Math.round(summary.movingSeconds),stopDuration:Math.round(summary.stopSeconds),stopCount:summary.stopCount,transportDistance:summary.transportDistance,duration:Math.round(summary.totalSeconds),avgSpeed:summary.avgSpeed,maxSpeed:summary.maxSpeed,gpsVerified:true,trackingMode:'gps',gpsFilteredPoints:summary.filteredPoints||0,gpsDiscontinuities:summary.discontinuities||0,gpsSpoofDetected:summary.spoofDetected===true,ratingEligible:mode==='moto'?summary.distance>=150:true,hikeDays:mode==='hike'?1:null,hikeDistance:mode==='hike'?summary.distance:null,startedAt:startedRef.current,endedAt:finishedAt};
    resultData.ownerId=userId;
    resultData.emitGpsFinish=true;
    setResult(resultData);
    try{queuePendingGpsSession(resultData);}catch{setGpsMessage('Не получилось сохранить маршрут на устройстве. Не закрывай экран; освободи место и повтори сохранение.');}
  }

  async function startGps(){
    if(mode==='flaneuring'){await startFlaneuring();return;}
    setGpsMessage('');setResult(null);setManualOpen(false);
    if(!native){setGpsMessage('GPS-запись маршрута сейчас доступна в Android-приложении. Здесь можно внести тренировку вручную.');setManualOpen(true);return;}
    try{
      setDateKey(localDateKey());pointsRef.current=[];startedRef.current=new Date().toISOString();setTrackPoints([]);
      await BackgroundGeolocation.start({backgroundTitle:'Форма · '+meta.label,backgroundMessage:'Идёт запись маршрута. Нажмите, чтобы вернуться в «Форму».',requestPermissions:true,stale:false,distanceFilter:0,minIntervalMs:2000},(position,err)=>{
        if(err){if(err.code==='NOT_AUTHORIZED'){setGpsMessage('Нет разрешения на геолокацию. Разрешите GPS или внесите тренировку вручную.');setManualOpen(true);}return;}
        appendPoint(position,false);
      });
      watchRef.current='gps';setTracking(true);
      try{
        const user=(await getSharedSession())?.data?.session?.user;
        if(user)await supabase.from('feed_events').insert({actor_id:user.id,event_type:'gps_started',activity_type:mode,title:title.trim()||meta.label,payload:{started_at:startedRef.current}});
      }catch(feedErr){
        console.warn('Forma GPS feed start skipped offline',feedErr);
      }
    }catch(err){
      console.warn('Forma GPS start failed',err);setTracking(false);
      setGpsMessage('Не удалось запустить GPS. Проверьте разрешение геолокации или внесите тренировку вручную.');setManualOpen(true);
    }
  }

  async function startFlaneuring(){
    setGpsMessage('');setResult(null);setManualOpen(false);setMode('flaneuring');
    if(!native){setGpsMessage('Фланирование с автозавершением доступно в Android-приложении.');return;}
    try{
      await requestDeviceNotificationPermission().catch(()=>false);
      const state=await Flaneuring.start();
      setDateKey(localDateKey());
      setFlaneuringState(state);
      startedRef.current=Number(state.startedAt)||Date.now();
      pointsRef.current=Array.isArray(state.points)?state.points:[];
      setTrackPoints(pointsRef.current);
      watchRef.current='flaneuring-native';setTracking(true);
      try{
        const user=(await getSharedSession())?.data?.session?.user;
        if(user)await supabase.from('feed_events').insert({actor_id:user.id,event_type:'gps_started',activity_type:'flaneuring',title:'Фланирование',payload:{started_at:new Date(startedRef.current).toISOString()}});
      }catch(feedErr){console.warn('Forma flaneuring feed start failed offline',feedErr);}
    }catch(err){
      console.warn('Forma flaneuring start failed',err);
      setTracking(false);watchRef.current=null;
      setGpsMessage('Не удалось начать фланирование. Разрешите Forma доступ к геолокации.');
    }
  }

  async function stopFlaneuring(){
    if(!native)return;
    setSaving(true);setGpsMessage('');
    try{
      const completed=await Flaneuring.stop();
      const payload={...flaneuringPayload(completed),emitGpsFinish:true};
      setTracking(false);watchRef.current=null;setFlaneuringState(null);setResult(payload);
      try{
        await onSave(payload);
        await Flaneuring.clearCompleted({sessionId:completed.sessionId});
      }catch(err){
        console.warn('Forma flaneuring manual save failed',err);
        setGpsMessage('Фланирование сохранено на телефоне. Синхронизируем автоматически, когда появится интернет.');
      }
    }finally{setSaving(false);}
  }

  async function startOrResumeExpedition(){
    setGpsMessage('');setResult(null);setManualOpen(false);setMode('hike');
    if(!native){setGpsMessage('Офлайн-поход с контрольными точками доступен в Android-приложении.');return;}
    try{
      const existing=loadExpeditionDraft(),started=existing?.startedAt||new Date().toISOString();
      startedRef.current=started;pointsRef.current=existing?.points||[];setTrackPoints(pointsRef.current);
      const draft={id:existing?.id||crypto.randomUUID(),active:true,startedAt:started,title:title.trim()||existing?.title||'Многодневный поход',points:pointsRef.current};
      setExpedition(draft);persistExpeditionDraft(draft);
      await BackgroundGeolocation.start({backgroundTitle:'Форма · многодневный поход',backgroundMessage:'Редкие GPS-точки сохраняются офлайн. Интернет не нужен.',requestPermissions:true,stale:false,distanceFilter:25,minIntervalMs:300000},(position,err)=>{if(err)return;appendPoint(position,true);});
      watchRef.current='expedition';setTracking(true);
    }catch(err){console.warn('Forma expedition start failed',err);setGpsMessage('Не удалось запустить офлайн-запись похода. Проверьте разрешение геолокации.');}
  }

  async function finishExpedition(){
    const active=watchRef.current;watchRef.current=null;if(active)await BackgroundGeolocation.stop().catch(()=>{});setTracking(false);
    const draft=loadExpeditionDraft()||expedition;if(!draft)return;
    const summary=summarizeRoute(draft.points||[],'hike'),days=expeditionDays(draft.points||[]),verified=days.filter(d=>d.pointCount>=2);
    if(!verified.length){setGpsMessage('Пока недостаточно контрольных GPS-точек. Продолжите запись похода.');return;}
    setSaving(true);
    try{
      await onSaveExpedition({draftId:draft.id,title:draft.title||'Многодневный поход',startDate:verified[0].date,days:verified,distance:summary.distance,duration:summary.totalSeconds,movingDuration:summary.movingSeconds,transportDistance:summary.transportDistance,routePoints:compactRoutePoints(summary.points),startedAt:draft.startedAt,endedAt:new Date().toISOString()});
      persistExpeditionDraft(null);setExpedition(null);pointsRef.current=[];setTrackPoints([]);
    }catch(err){
      console.warn('Forma expedition sync failed',err);setGpsMessage('Поход сохранён на телефоне. Данные не потеряны — синхронизируйте, когда появится интернет.');
    }finally{setSaving(false);}
  }

  async function saveManual(){
    if(mode==='flaneuring')return;
    setSaving(true);
    try{
      const km=Math.max(0,Number(distance)||0),payload={type:mode,date:dateKey,title:title.trim()||meta.label,distance:km,trackingMode:'manual',gpsVerified:false,ratingEligible:mode==='moto'?false:dateKey===localDateKey()};
      if(mode==='hike'){payload.hikeDays=1;payload.hikeDistance=km;}
      await onSave(payload);
    }finally{setSaving(false);}
  }

  async function saveGpsResult(){
    if(!result)return;
    setSaving(true);setGpsMessage('');
    try{
      if(result.type==='flaneuring'){
        await onSave(result);
        await Flaneuring.clearCompleted({sessionId:result.draftId}).catch(()=>{});
        return;
      }
      const payload={draftId:result.draftId,emitGpsFinish:result.emitGpsFinish===true,type:result.type||mode,date:result.date||localDateKey(),title:result.title,distance:result.distance,duration:result.duration,movingDuration:result.movingDuration,stopDuration:result.stopDuration,stopCount:result.stopCount,transportDistance:result.transportDistance,avgSpeed:result.avgSpeed,maxSpeed:result.maxSpeed,routePoints:result.routePoints,startedAt:result.startedAt,endedAt:result.endedAt,trackingMode:'gps',gpsVerified:true,gpsFilteredPoints:result.filteredPoints??0,gpsDiscontinuities:result.discontinuities??0,gpsSpoofDetected:result.spoofDetected===true,ratingEligible:(result.type||mode)==='moto'?result.distance>=150:true};
      if((result.type||mode)==='hike'){payload.hikeDays=1;payload.hikeDistance=result.distance;}
      await onSave(payload);
      removePendingGpsSession(result.draftId);
    }catch(err){
      console.warn('Forma GPS save deferred offline',err);
      if(result.type!=='flaneuring'){
        try{queuePendingGpsSession({...result,ownerId:userId});}catch{setGpsMessage('Не удалось записать тренировку на телефон. Не закрывай экран; освободи место и повтори сохранение.');return;}
      }
      setGpsMessage('Тренировка сохранена на телефоне. Интернет не нужен — Forma синхронизирует её автоматически, когда сеть появится.');
    }finally{setSaving(false);}
  }

  if(result)return <main className={'sub-screen outdoor-training-screen outdoor-'+mode}>
    <ScreenBack onBack={()=>setResult(null)} title="Тренировка завершена"/>
    <RouteResultCard session={result}/>
    {result.type==='flaneuring'&&result.autoEnded&&<div className="flaneuring-auto-note"><strong>Завершено автоматически</strong><span>Два часа без заметного перемещения не включены во время активности.</span></div>}
    {mode==='moto'&&result.distance<150&&<div className="manual-rating-note">Мото сохранится в истории и статистике, но активный день начисляется только за GPS-поездку от 150 км.</div>}
    {gpsMessage&&<div className="gps-message">{gpsMessage}</div>}
    <button className="gradient-button" onClick={saveGpsResult} disabled={saving}>{saving?'Синхронизирую…':result.type==='flaneuring'?'Синхронизировать':'Сохранить тренировку'}</button>
  </main>;

  const recent=[...history].sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at||'').localeCompare(String(a.created_at||''))).slice(0,3);
  const flanLastMove=Number(flaneuringState?.lastMoveAt)||0;
  const flanIdleSec=flanLastMove?Math.max(0,(Date.now()-flanLastMove)/1000):0;
  const flanRemaining=Math.max(0,7200-flanIdleSec);

  return <main className={'sub-screen outdoor-training-screen outdoor-'+mode}>
    <ScreenBack onBack={onBack} title="GPS / улица"/>
    <div className="outdoor-mode-tabs">{OUTDOOR_MODES.map(x=><button key={x.id} className={mode===x.id?'active':''} onClick={()=>selectMode(x.id)} disabled={tracking}><span>{x.icon}</span>{x.label}</button>)}</div>

    {expedition&&!tracking&&mode==='hike'&&<section className="expedition-resume-card"><small>ОФЛАЙН-ПОХОД СОХРАНЁН НА ТЕЛЕФОНЕ</small><strong>{expedition.title||'Многодневный поход'}</strong><span>{expedition.points?.length||0} контрольных GPS-точек</span><button className="gradient-button" onClick={startOrResumeExpedition}>Продолжить запись</button><button className="secondary-dark" onClick={finishExpedition} disabled={saving}>{saving?'Синхронизирую…':'Завершить и синхронизировать'}</button></section>}

    {tracking&&mode==='flaneuring'&&<section className="gps-live-card flaneuring-live">
      <div className="gps-live-pulse"><i/>Фланирование · запись идёт</div>
      <RouteSketch points={live.points}/>
      <div className="flaneuring-live-grid">
        <span><small>Прошло</small><strong>{formatDuration(live.totalSeconds)}</strong></span>
        <span><small>Весь маршрут</small><strong>{live.distance.toFixed(1)} км</strong></span>
        <span><small>Пешком ≤6 км/ч</small><strong>{live.walkingDistance.toFixed(1)} км</strong></span>
        <span><small>Транспорт</small><strong>{live.transportDistance.toFixed(1)} км</strong></span>
        <span><small>Набор</small><strong>{live.elevationGain?Math.round(live.elevationGain)+' м':'—'}</strong></span>
        <span><small>Высоты</small><strong>{live.elevationMin!=null&&live.elevationMax!=null?Math.round(live.elevationMin)+'–'+Math.round(live.elevationMax)+' м':'—'}</strong></span>
      </div>
      <div className="flaneuring-autostop"><small>Автозавершение</small><strong>{flanRemaining>0?formatDuration(flanRemaining):'скоро'}</strong><span>если не будет заметного перемещения</span></div>
      <button className="stop-gps-button" onClick={stopFlaneuring} disabled={saving}>{saving?'Завершаю…':'Завершить сейчас'}</button>
    </section>}

    {tracking&&mode!=='flaneuring'&&<section className={'gps-live-card '+(watchRef.current==='expedition'?'expedition-live':'')}>
      <div className="gps-live-pulse"><i/>{watchRef.current==='expedition'?'Офлайн-поход · контрольные точки':'GPS записывает'}</div>
      <RouteSketch points={live.points||trackPoints}/>
      {Number(live.filteredPoints||0)>0&&<small className="gps-protection-live">GPS-защита отфильтровала {live.filteredPoints} аномальных GPS-точек</small>}
      <div className="gps-live-metrics"><span><small>{mode==='hike'?'Пешком':'Дистанция'}</small><strong>{live.distance.toFixed(2)} км</strong></span><span><small>{mode==='hike'?'Всего':'В движении'}</small><strong>{formatDuration(mode==='hike'?live.totalSeconds:live.movingSeconds)}</strong></span><span><small>{mode==='hike'?'Транспорт':'Средняя'}</small><strong>{mode==='hike'?live.transportDistance.toFixed(1)+' км':live.avgSpeed.toFixed(1)+' км/ч'}</strong></span></div>
      {(mode==='bike'||mode==='run'||mode==='moto')&&<small className="gps-stop-live">{mode==='moto'?'Отдых ≥2 мин':'Остановки ≥10 сек'}: {live.stopCount} · {formatDuration(live.stopSeconds)}</small>}
      {watchRef.current==='expedition'?<button className="stop-gps-button" onClick={finishExpedition}>Завершить многодневный поход</button>:<button className="stop-gps-button" onClick={stopGps}>Завершить тренировку</button>}
    </section>}

    {!tracking&&!expedition&&<section className="outdoor-actions outdoor-actions-v17">
      {mode==='flaneuring'
        ?<button className="gradient-button start-gps-button flaneuring-start" onClick={startFlaneuring}><span>🧭</span>Начать фланирование</button>
        :<button className="gradient-button start-gps-button" onClick={startGps}><span>⌖</span>Начать GPS-тренировку</button>}
      {mode==='hike'&&<button className="secondary-dark expedition-button" onClick={startOrResumeExpedition}>Многодневный поход · офлайн</button>}
      {mode!=='flaneuring'&&<button className="secondary-dark manual-training-button" onClick={()=>setManualOpen(v=>!v)}>Записать вручную</button>}
      <small>{
        mode==='flaneuring'
          ?'Без плана: пешком, поезд, машина, мото — всё одним маршрутом. Пешком считается скорость до 6 км/ч. После 2 часов без заметного перемещения Forma завершит запись сама и вычтет эти два часа.'
          :mode==='hike'
            ?'В ПВД транспортные отрезки быстрее 10 км/ч отмечаются пунктиром и не входят в пеший километраж.'
            :mode==='moto'
              ?'Мото даёт активный день только при GPS-подтверждении и дистанции от 150 км.'
              :'GPS — основной режим. Ручная запись остаётся полноценным способом добавить тренировку.'
      }</small>
    </section>}

    {gpsMessage&&<div className="gps-message">{gpsMessage}</div>}

    {manualOpen&&!tracking&&mode!=='flaneuring'&&<section className="glass-card simple-form outdoor-manual-form"><label className="date-control embedded"><span>Дата</span><input type="date" value={dateKey} max={localDateKey()} onChange={e=>setDateKey(e.target.value)}/></label><label className="dark-field"><span>Название — необязательно</span><input value={title} onChange={e=>setTitle(e.target.value)} placeholder={mode==='bike'?'Вечерняя поездка':mode==='run'?'Пробежка':mode==='moto'?'Мотопрогулка':'ПВД / Поход'}/></label><label className="dark-field"><span>Расстояние, км</span><input inputMode="decimal" type="number" min="0" step="0.1" value={distance} onChange={e=>setDistance(e.target.value)} placeholder="12.5"/></label>{(dateKey<localDateKey()||mode==='moto')&&<small className="manual-rating-note">{mode==='moto'?'Ручная запись Мото идёт в историю и статистику, но без рейтинговых баллов.':'Запись задним числом попадёт в историю и статистику, но не даст рейтинговых баллов.'}</small>}<button className="gradient-button" onClick={saveManual} disabled={saving}>{saving?'Сохраняю…':'Сохранить вручную'}</button></section>}

    {!tracking&&!manualOpen&&!expedition&&<section className="outdoor-stats-v17"><h2>Твоя статистика</h2><section className="outdoor-summary glass-card"><div><small>Всего</small><strong>{totalDistance.toFixed(1)} км</strong></div><div><small>Среднее</small><strong>{avgDistance.toFixed(1)} км</strong><em>за активность</em></div></section>{!!recent.length&&<div className="outdoor-recent-v17"><header><strong>Последние активности</strong><span>{history.length} всего</span></header>{recent.map(item=><div key={item.id}><span>{formatDate(item.date,{day:'numeric',month:'short'})}</span><strong>{item.title||meta.label}</strong><b>{sessionValue(item)}</b></div>)}</div>}</section>}
  </main>;
}

function CrossFitTraining({dateKey,setDateKey,onBack,onSave}){
  const [coachNotice,setCoachNotice]=useState(false);
  const [title,setTitle]=useState(''),[exercises,setExercises]=useState(''),[saving,setSaving]=useState(false);
  const [watchRunning,setWatchRunning]=useState(false),[watchAccum,setWatchAccum]=useState(0),watchStarted=useRef(null);
  const [workSec,setWorkSec]=useState(20),[restSec,setRestSec]=useState(10),[tabataRunning,setTabataRunning]=useState(false),[tabataPhase,setTabataPhase]=useState('work'),[tabataRemain,setTabataRemain]=useState(20),[tabataRound,setTabataRound]=useState(1);
  const phaseRef=useRef('work'),phaseEndRef=useRef(0),beepRef=useRef(null);
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{if(!watchRunning&&!tabataRunning)return;const id=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(id);},[watchRunning,tabataRunning]);
  const watchMs=watchAccum+(watchRunning&&watchStarted.current?Math.max(0,now-watchStarted.current):0);
  useEffect(()=>{
    if(!tabataRunning)return;const t=now;let end=phaseEndRef.current,phase=phaseRef.current,round=tabataRound,changed=false,guard=0;
    while(t>=end&&guard<50){phase=phase==='work'?'rest':'work';if(phase==='work')round+=1;end+=Math.max(1,phase==='work'?Number(workSec):Number(restSec))*1000;changed=true;guard+=1;}
    if(changed){phaseRef.current=phase;phaseEndRef.current=end;setTabataPhase(phase);setTabataRound(round);beepRef.current=null;playRoundGong();}
    const rem=Math.max(0,Math.ceil((end-t)/1000));setTabataRemain(rem);if(rem>0&&rem<=5&&beepRef.current!==rem){beepRef.current=rem;playTone(980,.085,.07,'square');navigator.vibrate?.(12);}
  },[now,tabataRunning,workSec,restSec]);
  function startWatch(){ensureAudioContext();if(watchRunning)return;watchStarted.current=Date.now();setWatchRunning(true);}
  function pauseWatch(){if(!watchRunning)return;setWatchAccum(v=>v+Math.max(0,Date.now()-watchStarted.current));watchStarted.current=null;setWatchRunning(false);}
  function resetWatch(){watchStarted.current=null;setWatchRunning(false);setWatchAccum(0);}
  function startTabata(){ensureAudioContext();const w=Math.max(1,Number(workSec)||20);setWorkSec(w);phaseRef.current='work';setTabataPhase('work');setTabataRound(1);setTabataRemain(w);phaseEndRef.current=Date.now()+w*1000;beepRef.current=null;setTabataRunning(true);playRoundGong();}
  function stopTabata(){if(tabataRunning)playFinalGong();setTabataRunning(false);beepRef.current=null;}
  async function save(){setSaving(true);try{if(watchRunning)pauseWatch();await onSave({type:'crossfit',date:dateKey,title:title.trim()||'CrossFit',workoutText:exercises.trim(),duration:Math.round(watchMs/1000)});}finally{setSaving(false);}}
  return <main className="sub-screen crossfit-screen"><ScreenBack onBack={onBack} title="CrossFit"/><button type="button" className="gradient-button" style={{width:"100%",minHeight:50,margin:"14px 0 8px",fontWeight:800}} onClick={()=>setCoachNotice(true)}>Тренировка от тренера · CrossFit</button>{coachNotice&&<p className="soft-text" role="status">Пока эта функция в разработке.</p>}<p className="eyebrow-dark">Тренировка</p><h1>CrossFit</h1>
    <label className="date-control add-date-compact"><span>Дата</span><input type="date" value={dateKey} onChange={e=>setDateKey(e.target.value)}/></label>
    <section className="glass-card crossfit-exercises"><label><span>Упражнения / комплекс</span><textarea value={exercises} onChange={e=>setExercises(e.target.value)} placeholder="Например: 5 раундов · 10 подтягиваний · 20 махов · 15 бурпи"/></label><label className="dark-field"><span>Название — необязательно</span><input value={title} onChange={e=>setTitle(e.target.value)} placeholder="CrossFit"/></label></section>
    <section className="glass-card crossfit-timer"><header><strong>Секундомер</strong><b>{formatDuration(watchMs/1000)}</b></header><div>{!watchRunning?<button className="gradient-button" onClick={startWatch}>{watchMs?'Продолжить':'Старт'}</button>:<button className="secondary-dark" onClick={pauseWatch}>Пауза</button>}<button className="secondary-dark" onClick={resetWatch}>Сброс</button></div></section>
    <section className={'glass-card tabata-card '+(tabataRunning?tabataPhase:'idle')}><header><div><small>Tabata</small><strong>{tabataRunning?(tabataPhase==='work'?'РАБОТА':'ОТДЫХ'):'Интервальный таймер'}</strong></div><b>{tabataRunning?tabataRemain+' сек':'—'}</b></header><div className="tabata-fields"><label><span>Нагрузка, сек</span><input type="number" min="1" max="3600" value={workSec} disabled={tabataRunning} onChange={e=>setWorkSec(e.target.value)}/></label><label><span>Отдых, сек</span><input type="number" min="1" max="3600" value={restSec} disabled={tabataRunning} onChange={e=>setRestSec(e.target.value)}/></label></div>{tabataRunning&&<p>Раунд {tabataRound} · за 5 секунд до смены этапа идут сигналы</p>}<div>{!tabataRunning?<button className="gradient-button" onClick={startTabata}>Запустить Tabata</button>:<button className="stop-gps-button" onClick={stopTabata}>Остановить</button>}</div></section>
    <button className="gradient-button crossfit-save" onClick={save} disabled={saving}>{saving?'Сохраняю…':isFuture(dateKey)?'Запланировать':'Сохранить CrossFit'}</button>
  </main>;
}
function SimpleTraining({type,dateKey,setDateKey,sessions,onBack,onSave}){
  const meta=activityMeta(type);
  const [title,setTitle]=useState('');
  const [value,setValue]=useState('');
  const [saving,setSaving]=useState(false);

  const list=[...sessions]
    .filter(s=>s.type===type&&isHistorySession(s))
    .sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const previous=list.slice(0,5);

  let valueLabel='',placeholder='',totalLabel='',totalValue='';
  if(type==='bike'){
    valueLabel='Километраж, км';placeholder='32.5';totalLabel='Общий пробег';
    totalValue=`${list.reduce((sum,x)=>sum+(Number(x.distance)||0),0).toLocaleString('ru-RU')} км`;
  }else{
    valueLabel='Количество шагов';placeholder='20000';totalLabel='Всего шагов';
    totalValue=list.reduce((sum,x)=>sum+(Number(x.steps)||0),0).toLocaleString('ru-RU');
  }

  async function save(){
    setSaving(true);
    try{
      const payload={type,date:dateKey,title:title.trim()||meta.label};
      if(type==='bike')payload.distance=Number(value)||0;
      if(type==='walk')payload.steps=Number(value)||0;
      await onSave(payload);
    }finally{setSaving(false);}
  }

  const placeholderTitle=type==='bike'?'Вечерняя поездка':'Прогулка по набережной';

  return <main className="sub-screen simple-training-screen">
    <ScreenBack onBack={onBack} title={meta.label}/>

    <section className="metric-hero"><ActivityGlyph type={type} className={meta.accent}/><div><small>{totalLabel}</small><strong>{totalValue||'0'}</strong></div></section>

    <section className="glass-card simple-form">
      <label className="date-control embedded"><span>Дата</span><input type="date" value={dateKey} onChange={e=>setDateKey(e.target.value)}/></label>
      <label className="dark-field"><span>Название — необязательно</span><input value={title} onChange={e=>setTitle(e.target.value)} placeholder={placeholderTitle}/></label>
      <label className="dark-field"><span>{valueLabel} — необязательно</span><input inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)} placeholder={placeholder}/></label>
      <button className="gradient-button save-simple" onClick={save} disabled={saving}>{saving?'Сохраняю…':isFuture(dateKey)?'Запланировать':'Сохранить тренировку'}</button>
      {type==='walk'&&<small className="walk-rule">Менее 10 000 шагов сохранится в календаре и истории, но без номера, баллов, галочки и статистики.</small>}
    </section>

    <section className="recent-section">
      <header><h2>Последние 5</h2><span>{list.length} всего</span></header>
      {!previous.length&&<div className="empty-state compact-empty">Пока нет сохранённых тренировок.</div>}
      {previous.map(s=><article className="recent-row" key={s.id}>
        <span className={`recent-number ${meta.accent}`}>{s.displayNumber?`№${s.displayNumber}`:'—'}</span>
        <div><strong>{s.title||meta.label}</strong><small>{formatDate(s.date,{day:'numeric',month:'long',year:'numeric'})}</small></div>
        <b>{sessionValue(s)}</b>
      </article>)}
    </section>
  </main>;
}

function History({sessions,onDelete,onUpdate,onRepeat,filterType=null}){
  const ordered=[...sessions]
    .filter(s=>isHistorySession(s)&&(!filterType||s.type===filterType))
    .sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const [openId,setOpenId]=useState(null);
  const [editingId,setEditingId]=useState(null);
  const [editTitle,setEditTitle]=useState('');
  const [editDistance,setEditDistance]=useState('');
  const [editBusy,setEditBusy]=useState(false);
  const [editError,setEditError]=useState('');

  async function remove(s){
    if(!window.confirm('Удалить эту тренировку из истории?'))return;
    await onDelete(s.id);
    if(openId===s.id)setOpenId(null);
  }
  function beginEdit(s){
    if(!canEditSession(s))return;
    setEditingId(s.id);setEditError('');
    setEditTitle(s.title||activityMeta(s.type)?.label||'');
    setEditDistance(String(Number(s.distance||s.hikeDistance||0)||''));
  }
  async function saveEdit(s){
    setEditBusy(true);setEditError('');
    try{
      const patch={title:editTitle};
      if(['bike','run','hike','flaneuring'].includes(s.type))patch.distance=editDistance;
      await onUpdate(s.id,patch);
      setEditingId(null);
    }catch(err){setEditError(err.message||'Не получилось сохранить изменения.');}
    finally{setEditBusy(false);}
  }

  return <main className="tab-screen history-screen">
    <p className="eyebrow-dark">Все активности</p><h1>История тренировок</h1>
    {!ordered.length&&<div className="empty-state">Пока ни одной состоявшейся тренировки.</div>}

    <div className="master-history">{ordered.map(s=>{
      const meta=activityMeta(s.type);
      const open=openId===s.id;
      return <article className={`master-history-row ${open?'open':''}`} key={s.id}>
        <div className="history-row-controls">
          <button className="history-main-button" onClick={()=>setOpenId(open?null:s.id)}>
            <span className={`history-type-icon ${meta?.accent||''}`}><ActivityGlyph type={s.type} className={meta?.accent||''}/></span>
            <span className="history-copy">
              <strong>{s.displayNumber?`Тренировка №${s.displayNumber} · `:''}{s.title||meta?.label}</strong>
              <small>{formatDate(s.date,{day:'numeric',month:'long',year:'numeric'})}{!s.ratingEligible&&s.type!=='walk'?' · без рейтинга':(!s.displayNumber&&s.type==='walk'?' · без баллов':'')}</small>
            </span>
            <span className="history-value">{sessionValue(s)}</span>
            <b>{open?'⌃':'⌄'}</b>
          </button>
          <button className="delete-training-button" onClick={()=>remove(s)} aria-label="Удалить">×</button>
        </div>

        {open&&<div className="master-detail">
          {s.routePoints?.length?<RouteResultCard session={s} compact/>:s.type==='gym'
            ?<>{s.gymGroup==='custom'?<ReadonlyExerciseBlock title="Упражнения" rows={s.baseRows||[]}/>:<><ReadonlyExerciseBlock title="База" rows={s.baseRows||[]}/><ReadonlyExerciseBlock title="Доп" rows={s.extraRows||[]}/></>}<div className="history-tonnage">Тоннаж: <strong>{formatKg(workoutTonnage(s.baseRows||[],s.extraRows||[]))} кг</strong></div><button type="button" className="secondary-dark gym-repeat-button" onClick={()=>onRepeat(s)}>Повторить тренировку</button></>
            :s.type==='workout'?<p className="workout-history-text">{s.workoutText||'Описание не сохранено.'}</p>
            :s.type==='hike'?<div className="hike-history-detail"><strong>{s.title||'Хайкинг'}</strong><span>{Math.max(Number(s.hikeDays)||1,1)} дн.</span><span>{Number(s.distance||s.hikeDistance||0).toLocaleString('ru-RU')} км</span></div>
            :s.type==='combat'?<div className="combat-history-detail"><strong>{s.combatType||s.title||'Единоборства'}</strong></div>
            :s.type==='crossfit'?<div className="crossfit-history-detail"><strong>{s.title||'CrossFit'}</strong><span>{s.duration?formatDuration(s.duration):'Без времени'}</span><p>{s.workoutText||'Комплекс не указан.'}</p></div>
            :<p>{sessionValue(s)}</p>}
          {canEditSession(s)&&editingId!==s.id&&<button type="button" className="history-edit-button-v18" onClick={()=>beginEdit(s)}>Редактировать · доступно 24 часа</button>}
          {editingId===s.id&&<div className="history-edit-form-v18">
            <label><span>Название</span><input value={editTitle} onChange={e=>setEditTitle(e.target.value)} maxLength={120}/></label>
            {['bike','run','hike','flaneuring'].includes(s.type)&&<label><span>Километраж, км</span><input type="number" min="0" step="0.1" inputMode="decimal" value={editDistance} onChange={e=>setEditDistance(e.target.value)}/></label>}
            {s.gpsVerified&&['bike','run','hike','flaneuring'].includes(s.type)&&<small>Маршрут, время и исходные GPS-точки сохранятся. Меняется только отображаемый километраж.</small>}
            {editError&&<em>{editError}</em>}
            <div><button type="button" className="secondary-dark" onClick={()=>setEditingId(null)} disabled={editBusy}>Отмена</button><button type="button" className="gradient-button" onClick={()=>saveEdit(s)} disabled={editBusy}>{editBusy?'Сохраняю…':'Сохранить'}</button></div>
          </div>}
        </div>}
      </article>;
    })}</div>
  </main>;
}

function Statistics({sessions,dailySteps,isBoss,hookahEvents,hookahStartedOn,profile,memberCount,onOpenMembers}){
  const [range,setRange]=useState('30d');
  const [customStart,setCustomStart]=useState(localDateKey(addDays(new Date(),-30)));
  const [customEnd,setCustomEnd]=useState(localDateKey());
  const season=seasonMeta();

  const today=new Date();
  let start,end=localDateKey(today);

  if(range==='prev-month'){
    const first=new Date(today.getFullYear(),today.getMonth(),1,12);
    start=localDateKey(addMonths(first,-1));
    end=localDateKey(addDays(first,-1));
  }else if(range==='30d')start=localDateKey(addDays(today,-29));
  else if(range==='6m')start=localDateKey(addMonths(today,-6));
  else if(range==='1y')start=localDateKey(addYears(today,-1));
  else{start=customStart;end=customEnd;}

  const filtered=sessions.filter(s=>isStatsSession(s)&&s.date>=start&&s.date<=end);
  const gymSessions=filtered.filter(s=>s.type==='gym');
  const gym=gymSessions.length;
  const tonnage=gymSessions.reduce((n,s)=>n+workoutTonnage(s.baseRows||[],s.extraRows||[]),0);
  const avgTonnage=gym?tonnage/gym:0;
  const bikeSessions=filtered.filter(s=>s.type==='bike');
  const bike=bikeSessions.reduce((n,s)=>n+(Number(s.distance)||0),0);
  const avgBike=bikeSessions.length?bike/bikeSessions.length:0;
  const runSessions=filtered.filter(s=>s.type==='run');
  const runDistance=runSessions.reduce((n,s)=>n+(Number(s.distance)||0),0);
  const avgRun=runSessions.length?runDistance/runSessions.length:0;
  const stepRows=(dailySteps||[]).filter(x=>x.date>=start&&x.date<=end);
  const stepTotal=stepRows.reduce((n,x)=>n+(Number(x.steps)||0),0);
  const avgSteps=stepRows.length?stepTotal/stepRows.length:0;
  const workoutCount=filtered.filter(s=>s.type==='workout').length;
  const combatCount=filtered.filter(s=>s.type==='combat').length;
  const hikes=filtered.filter(s=>s.type==='hike');
  const hikeCount=hikes.length;
  const hikeDays=hikes.reduce((n,s)=>n+(Math.max(Number(s.hikeDays)||1,1)),0);
  const hikeDistance=hikes.reduce((n,s)=>n+(Number(s.hikeDistance)||0),0);
  const todayKey=localDateKey();
  const trackedStart=start<hookahStartedOn?hookahStartedOn:start;
  const trackedEnd=end>todayKey?todayKey:end;
  const hookahInRange=isBoss?hookahEvents.filter(h=>h.event_date>=trackedStart&&h.event_date<=trackedEnd):[];
  const hookahCount=hookahInRange.length;
  const hookahDays=trackedEnd>=trackedStart?daysBetween(trackedStart,trackedEnd)+1:0;
  const hookahSlots=hookahDays*2;
  const hookahPossible=hookahDays*1000;
  const hookahByDay=hookahInRange.reduce((map,h)=>{
    map[h.event_date]=(map[h.event_date]||0)+1;
    return map;
  },{});
  const hookahLost=Object.values(hookahByDay).reduce((sum,count)=>sum+Math.min(Number(count)||0,2)*500,0);
  const hookahEarned=Math.max(0,hookahPossible-hookahLost);
  const hookahWeeklyAvg=hookahDays?hookahCount*7/hookahDays:0;
  const ranges=[['prev-month','Прошедший месяц'],['30d','30 дней'],['6m','6 месяцев'],['1y','Год'],['custom','Свой диапазон']];

  return <main className="tab-screen stats-screen">
    <p className="eyebrow-dark">Сводка</p><h1>Статистика</h1>

    <button className="rank-summary-card" onClick={onOpenMembers}>
      <div><small>Сезон {season.name}. День {season.day} из {season.total}</small><strong>{profile?.points||0} баллов</strong></div>
      <div><span>Рейтинг</span><b>{profile?.rank?`#${profile.rank}`:'—'} <em>из {memberCount}</em></b></div>
      <i>›</i>
    </button>

    <div className="range-tabs">{ranges.map(([key,label])=><button key={key} className={range===key?'active':''} onClick={()=>setRange(key)}>{label}</button>)}</div>
    {range==='custom'&&<div className="custom-range"><label><span>От</span><input type="date" value={customStart} onChange={e=>setCustomStart(e.target.value)}/></label><label><span>До</span><input type="date" value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/></label></div>}
    <p className="range-caption">{formatDate(start)} — {formatDate(end)}</p>

    <div className="stats-grid-big">
      <StatCard type="gym" accent="violet" title="Тренажёрка" value={gym.toLocaleString('ru-RU')} unit="тренировок"/>
      <StatCard type="gym" accent="tonnage" title="Тоннаж" value={formatKg(tonnage)} unit="кг" secondary={gym?`Среднее ${formatKg(avgTonnage)} кг / трен.`:''}/>
      <StatCard type="bike" accent="amber" title="Вело" value={bike.toLocaleString('ru-RU')} unit="км" secondary={bikeSessions.length?`Среднее ${avgBike.toFixed(1)} км / поездку`:''}/>
      <StatCard type="run" accent="run" title="Бег" value={runDistance.toLocaleString('ru-RU')} unit="км" secondary={runSessions.length?`Среднее ${avgRun.toFixed(1)} км / пробежку`:''}/>
      <StatCard type="steps" accent="green" title="Шаги" value={stepTotal.toLocaleString('ru-RU')} unit="шагов" secondary={stepRows.length?`Среднее ${Math.round(avgSteps).toLocaleString('ru-RU')} / день`:''}/>
      <StatCard type="workout" accent="coral" title="Воркаут" value={workoutCount.toLocaleString('ru-RU')} unit="тренировок"/>
      <StatCard type="combat" accent="combat" title="Единоборства" value={combatCount.toLocaleString('ru-RU')} unit="тренировок"/>
      <HikeStats count={hikeCount} days={hikeDays} distance={hikeDistance}/>
    </div>
  </main>;
}

function StatCard({type,accent,title,value,unit,secondary='' }){
  return <article className={`stat-card ${accent}`}><span className="stat-icon"><ActivityGlyph type={type} className={accent}/></span><div className="stat-copy"><small>{title}</small><strong>{value}</strong><em>{unit}</em>{secondary&&<i>{secondary}</i>}</div></article>;
}

function Members({members,profile,previousTop5}){
  const season=seasonMeta();
  const leaderboardRef=useRef(null);
  const previousTheme=season.previousName==='лето'?'summer'
    :season.previousName==='зима'?'winter'
    :season.previousName==='весна'?'spring':'autumn';
  const previousVisible=(previousTop5||[]).filter(item=>Number(item.points)>0||item.name===profile?.name);

  useEffect(()=>{
    const list=leaderboardRef.current;
    if(!list)return;
    const timer=requestAnimationFrame(()=>{
      const me=list.querySelector('.leader-row.me');
      if(!me)return;
      const target=me.offsetTop-list.clientHeight/2+me.offsetHeight/2;
      list.scrollTop=Math.max(0,target);
    });
    return ()=>cancelAnimationFrame(timer);
  },[members.length,profile?.id]);

  return <main className="tab-screen members-screen">
    <div className="members-head">
      <div><p className="eyebrow-dark">Рейтинг</p><h1>Участники</h1></div>
      <strong>{members.length}</strong>
    </div>

    <section className="season-card">
      <strong>Сезон {season.name}</strong>
      <span>День {season.day} из {season.total}</span>
    </section>

    <p className="members-caption">Участников всего: {members.length}. Рейтинг этого сезона обнуляется в первый день следующего сезона.</p>

    <div className="leaderboard-scroll" ref={leaderboardRef}>
      <div className="leaderboard">{members.map(m=><article key={m.id} className={`leader-row ${m.id===profile?.id?'me':''}`}>
        <span className="rank-place">{m.rank}</span>
        <ProfileAvatar person={m} className="member-avatar"/>
        <div><strong>{m.name}{m.id===profile?.id?' · вы':''}</strong><small>{m.rank===1?'Лидер сезона':`Место №${m.rank}`}</small></div>
        <b>★ {m.points||0}</b>
      </article>)}</div>
    </div>

    <section className={`previous-season previous-season-${previousTheme}`}>
      <header><small>Прошлый сезон</small><h2>Топ-5 · {season.previousName}</h2></header>
      {!previousVisible.length&&<div className="empty-state compact-empty">В прошлом сезоне пока нет данных.</div>}
      <div className="previous-season-list">
        {previousVisible.map(item=><div className={`previous-row ${item.name===profile?.name?'me':''}`} key={`${item.rank}-${item.name}`}>
          <span>{item.rank}</span>
          <span className="previous-avatar">{item.name?.trim()?.[0]?.toUpperCase()||'У'}</span>
          <strong>{item.name}{item.name===profile?.name?' · вы':''}</strong>
          <b>★ {item.points}</b>
        </div>)}
      </div>
    </section>

    <p className="inactive-rule">Участники с нулевым рейтингом скрыты из списка. Общий счётчик включает всех участников. 15 000+ шагов считаются активным днём. Персональные штрафы могут уменьшать итоговый балл ниже нуля.</p>
  </main>;
}


function DateWheelV17({schedule,dailySteps,selectedDateKey,setSelectedDateKey}){
  const selectedDate=dateFromKey(selectedDateKey);
  const activeMonday=mondayOf(selectedDate);
  const weekStarts=[addDays(activeMonday,-7),activeMonday,addDays(activeMonday,7)];
  const todayKey=localDateKey();
  const weekdayShort=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

  function chooseDate(key){
    setSelectedDateKey(key);
    navigator.vibrate?.(7);
  }

  return <section id="home-calendar" className="week-calendar-shell calendar-v17 calendar-open" aria-label="Календарь тренировок">
    {selectedDateKey!==todayKey&&<button type="button" className="secondary-dark" onClick={()=>chooseDate(todayKey)}>Вернуться к сегодня</button>}
    <div className="week-columns">
      {weekStarts.map((weekStart,weekIndex)=>{
        const days=Array.from({length:7},(_,i)=>addDays(weekStart,i));
        const firstKey=localDateKey(days[0]);
        const lastKey=localDateKey(days[6]);
        return <article className={'week-column '+(weekIndex===1?'active-week':'side-week')} key={firstKey}>
          <header><span>{weekIndex===1?'Эта неделя':weekIndex===0?'Предыдущая':'Следующая'}</span><small>{formatDate(firstKey,{day:'numeric',month:'short'})} — {formatDate(lastKey,{day:'numeric',month:'short'})}</small></header>
          <div className="week-days">{days.map((date,i)=>{
            const key=localDateKey(date);
            const selected=key===selectedDateKey;
            const item=schedule[key];
            const trainingCompleted=item?.status==='completed';
            const stepsForDay=Number((dailySteps||[]).find(x=>x.date===key)?.steps||0);
            const stepsCompleted=!trainingCompleted&&stepsForDay>=15000;
            const displayType=trainingCompleted?item?.type:(stepsCompleted?'steps':item?.type);
            const meta=activityMeta(displayType);
            const completed=trainingCompleted||stepsCompleted;
            const today=key===todayKey;
            return <button type="button" key={key} className={'week-day '+(selected?'selected ':'')+(today?'today':'')} onClick={()=>chooseDate(key)}>
              <span className="week-day-date"><b>{weekdayShort[i]}</b><strong>{date.getDate()}</strong></span>
              <span className={'week-day-activity '+(meta?.accent||'')}>{meta?<ActivityGlyph type={displayType} className={meta.accent}/>:null}</span>
              <span className={'week-day-status '+(completed?'completed':'')}>{completed?'✓':''}</span>
            </button>;
          })}</div>
        </article>;
      })}
    </div>
  </section>;
}

function StepsHistoryV17({dailySteps,stepsStatus,stepsSyncing,diagnostics,onSync,onSettings,onBack}){
  const today=localDateKey();
  const rows=[...(dailySteps||[])].filter(x=>x.date<=today).sort((a,b)=>b.date.localeCompare(a.date));
  return <main className="sub-screen steps-history-v17">
    <ScreenBack onBack={onBack} title="Шаги"/>
    <p className="eyebrow-dark">История по дням</p><h1>Шаги</h1>
    <section className="steps-sync-panel" aria-live="polite">
      <p>{stepsStatusText(stepsStatus,dailySteps)}</p>
      {diagnostics?.checkedAt&&<small>Проверка: {new Date(diagnostics.checkedAt).toLocaleString('ru-RU')} · получено дней: {diagnostics.days}</small>}
      {diagnostics?.latest&&<small>Последний день источника: {formatDate(diagnostics.latest,{day:'numeric',month:'long'})}</small>}
      {diagnostics?.provider&&<small>Источник: {diagnostics.provider==='health_connect'?'Health Connect':diagnostics.provider==='google_recording'?'Системная запись Google':'не найден'}</small>}
      {stepsStatus!=='web'&&<small>Health Connect — основной источник; системная запись Google — резервный. Данные не суммируются. Автообновление каждый час в :55</small>}
      {stepsStatus!=='web'&&<div><button className="secondary-button" onClick={onSync} disabled={stepsSyncing}>{stepsSyncing?'Полностью обновляем…':'Обновить шаги'}</button><button className="secondary-button" onClick={onSettings}>Health Connect</button></div>}
      <details><summary>Если шаги есть в шагомере, но здесь их нет</summary><p>В Health Connect открой «Данные и доступ» → «Активность» → «Шаги» и проверь нужный день. Если записей нет, включи передачу шагов в приложении-источнике, если оно её поддерживает. Для Forma разреши чтение шагов. После этого вернись в Forma: синхронизация запускается при открытии приложения.</p></details>
    </section>
    {!rows.length&&<div className="empty-state">История шагов пока пуста.</div>}
    <div className="steps-history-list-v17">{rows.map(row=>{
      const active=!row.pending_sync&&Number(row.steps||0)>=15000;
      return <article key={row.date} className={active?'active-day':''}><div><strong>{formatDate(row.date,{day:'numeric',month:'long',year:'numeric'})}</strong><small>{row.pending_sync?'Ждёт синхронизации':active?'✓ активный день · 15 000+':''}</small></div><b>{Number(row.steps||0).toLocaleString('ru-RU')}</b></article>;
    })}</div>
  </main>;
}

function V17StatCard({type,accent,title,value,unit,secondary='',wide=false,onClick}){
  return <button type="button" className={'stat-card stat-card-v17 photo-stat-card '+accent+(wide?' stat-wide':'')} onClick={onClick}>
    <img className="forma-card-image" src={STAT_PHOTOS[type]||seriesPhoto} alt="" aria-hidden="true" loading="lazy" draggable="false"/>
    <span className="stat-copy"><small>{title}</small><strong>{value}</strong><em>{unit}</em>{secondary&&<i>{secondary}</i>}</span><b className="stat-open-arrow">›</b>
  </button>;
}

function HookahHistoryFullscreen({hookahEvents,hookahStartedOn,hookahProgramStartedOn,withdrawals,onClose}){
  const [weekOffset,setWeekOffset]=useState(0);
  const touchStart=useRef(null);
  const todayKey=localDateKey(),currentMonday=mondayOf(new Date()),weekStart=addDays(currentMonday,weekOffset*7);
  const weekdays=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  const days=Array.from({length:7},(_,i)=>localDateKey(addDays(weekStart,i)));
  function shift(delta){setWeekOffset(v=>Math.min(0,v+delta));}
  function touchEnd(e){if(touchStart.current==null)return;const dx=(e.changedTouches?.[0]?.clientX||0)-touchStart.current;touchStart.current=null;if(Math.abs(dx)<45)return;shift(dx<0?1:-1);}
  return <div className="hookah-fullscreen" onTouchStart={e=>{touchStart.current=e.touches?.[0]?.clientX??null;}} onTouchEnd={touchEnd}>
    <header className="hookah-fullscreen-head"><div><small>Фонд ерунды</small><h2>Кальян · история</h2></div><button onClick={onClose}>×</button></header>
    <section className="hookah-week-switch"><button onClick={()=>shift(-1)}>‹</button><div><strong>{weekOffset===0?'Эта неделя':formatDate(days[0],{day:'numeric',month:'short'})+' — '+formatDate(days[6],{day:'numeric',month:'short'})}</strong><small>Листай недели влево / вправо</small></div><button onClick={()=>shift(1)} disabled={weekOffset===0}>›</button></section>
    <section className="hookah-full-week">{days.map((key,i)=>{
      const plan=hookahDayPlan(key,hookahProgramStartedOn),ordinary=hookahCountForDate(hookahEvents,key),bonus=hookahEvents.some(h=>h.event_date===key&&h.isBonus),started=key>=hookahStartedOn,finished=key<todayKey,money=started?hookahEarningForDay(hookahEvents,key,hookahProgramStartedOn):null;
      return <article key={key} className={(finished?'finished ':'')+(money>0?'earned ':'')+(key===todayKey?'today ':'')}>
        <div className="hookah-day-name"><small>{weekdays[i]}</small><strong>{dateFromKey(key).getDate()}</strong></div>
        <div className="hookah-day-data"><span>{plan.label}</span><strong>{ordinary} / {plan.slots} обычных</strong>{bonus&&<em>Бонусный ✓</em>}</div>
        <div className="hookah-day-money">{!started?<small>—</small>:<><strong>{money.toLocaleString('ru-RU')} ₽</strong><small>{finished?'заработано':'можно заработать'}</small></>}</div>
      </article>;
    })}</section>
    <section className="withdraw-history-full"><header><strong>История выводов</strong><span>{withdrawals.length}</span></header>{!withdrawals.length?<small>Выводов пока не было.</small>:withdrawals.map(row=><div key={row.id}><span>{new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(row.withdrawn_at))}</span><b>{Number(row.amount||0).toLocaleString('ru-RU')} ₽</b></div>)}</section>
  </div>;
}

function StatisticsV17({desktop,userId,onProfile,sessions,dailySteps,profile,memberCount,onOpenMembers,onOpenHistory,onOpenSteps}){
  const [range,setRange]=useState('30d');
  const [customStart,setCustomStart]=useState(localDateKey(addDays(new Date(),-30)));
  const [customEnd,setCustomEnd]=useState(localDateKey());
  const season=seasonMeta();

  const today=new Date();
  let start,end=localDateKey(today);
  if(range==='prev-month'){
    const first=new Date(today.getFullYear(),today.getMonth(),1,12);
    start=localDateKey(addMonths(first,-1));end=localDateKey(addDays(first,-1));
  }else if(range==='30d')start=localDateKey(addDays(today,-29));
  else if(range==='6m')start=localDateKey(addMonths(today,-6));
  else if(range==='1y')start=localDateKey(addYears(today,-1));
  else{start=customStart;end=customEnd;}

  const filtered=sessions.filter(x=>isStatsSession(x)&&x.date>=start&&x.date<=end);
  const gymSessions=filtered.filter(x=>x.type==='gym');
  const gym=gymSessions.length;
  const tonnage=gymSessions.reduce((n,x)=>n+workoutTonnage(x.baseRows||[],x.extraRows||[]),0);
  const avgTonnage=gym?tonnage/gym:0;
  const bikeSessions=filtered.filter(x=>x.type==='bike');
  const bike=bikeSessions.reduce((n,x)=>n+(Number(x.distance)||0),0);
  const avgBike=bikeSessions.length?bike/bikeSessions.length:0;
  const runSessions=filtered.filter(x=>x.type==='run');
  const runDistance=runSessions.reduce((n,x)=>n+(Number(x.distance)||0),0);
  const avgRun=runSessions.length?runDistance/runSessions.length:0;
  const stepRows=(dailySteps||[]).filter(x=>x.date>=start&&x.date<=end);
  const stepTotal=stepRows.reduce((n,x)=>n+(Number(x.steps)||0),0);
  const avgSteps=stepRows.length?stepTotal/stepRows.length:0;
  const workoutCount=filtered.filter(x=>x.type==='workout').length;
  const combatCount=filtered.filter(x=>x.type==='combat').length;
  const crossfitCount=filtered.filter(x=>x.type==='crossfit').length;
  const motoSessions=filtered.filter(x=>x.type==='moto');
  const motoDistance=motoSessions.reduce((n,x)=>n+(Number(x.distance)||0),0);
  const avgMoto=motoSessions.length?motoDistance/motoSessions.length:0;
  const flaneuringSessions=filtered.filter(x=>x.type==='flaneuring');
  const flaneuringDistance=flaneuringSessions.reduce((n,x)=>n+(Number(x.distance)||0),0);
  const flaneuringWalking=flaneuringSessions.reduce((n,x)=>n+(Number(x.walkingDistance)||0),0);
  const flaneuringHours=flaneuringSessions.reduce((n,x)=>n+(Number(x.duration)||0),0)/3600;
  const hikes=filtered.filter(x=>x.type==='hike');
  const hikeCount=hikes.length;
  const hikeDays=hikes.reduce((n,x)=>n+Math.max(Number(x.hikeDays)||1,1),0);
  const hikeDistance=hikes.reduce((n,x)=>n+(Number(x.distance||x.hikeDistance)||0),0);

  const ranges=[['prev-month','Прошедший месяц'],['30d','30 дней'],['6m','6 месяцев'],['1y','Год'],['custom','Свой диапазон']];
  const compact=[];
  if(bike>0)compact.push({key:'bike',type:'bike',accent:'amber',title:'Вело',value:bike.toLocaleString('ru-RU'),unit:'км',secondary:bikeSessions.length?'Среднее '+avgBike.toFixed(1)+' км / поездку':'',open:()=>onOpenHistory('bike')});
  if(runDistance>0)compact.push({key:'run',type:'run',accent:'run',title:'Бег',value:runDistance.toLocaleString('ru-RU'),unit:'км',secondary:runSessions.length?'Среднее '+avgRun.toFixed(1)+' км / пробежку':'',open:()=>onOpenHistory('run')});
  if(hikeCount>0)compact.push({key:'hike',type:'hike',accent:'hike',title:'ПВД / Поход',value:(hikeDistance||hikeCount).toLocaleString('ru-RU'),unit:hikeDistance?'км':'походов',secondary:hikeCount+' походов · '+hikeDays+' дн.',open:()=>onOpenHistory('hike')});
  if(motoDistance>0)compact.push({key:'moto',type:'moto',accent:'moto',title:'Мото',value:motoDistance.toLocaleString('ru-RU'),unit:'км',secondary:motoSessions.length?'Среднее '+avgMoto.toFixed(1)+' км / поездку':'',open:()=>onOpenHistory('moto')});
  if(flaneuringSessions.length>0)compact.push({key:'flaneuring',type:'flaneuring',accent:'flaneuring',title:'Фланирование',value:flaneuringWalking.toFixed(1),unit:'км пешком',secondary:flaneuringDistance.toFixed(1)+' км всего · '+flaneuringHours.toFixed(1)+' ч',open:()=>onOpenHistory('flaneuring')});
  if(stepTotal>0)compact.push({key:'steps',type:'steps',accent:'green',title:'Шаги',value:stepTotal.toLocaleString('ru-RU'),unit:'шагов',secondary:stepRows.length?'Среднее '+Math.round(avgSteps).toLocaleString('ru-RU')+' / день':'',open:onOpenSteps});
  if(workoutCount>0)compact.push({key:'workout',type:'workout',accent:'coral',title:'Воркаут',value:workoutCount.toLocaleString('ru-RU'),unit:'тренировок',secondary:'',open:()=>onOpenHistory('workout')});
  if(combatCount>0)compact.push({key:'combat',type:'combat',accent:'combat',title:'Единоборства',value:combatCount.toLocaleString('ru-RU'),unit:'тренировок',secondary:'',open:()=>onOpenHistory('combat')});
  if(crossfitCount>0)compact.push({key:'crossfit',type:'crossfit',accent:'crossfit',title:'CrossFit',value:crossfitCount.toLocaleString('ru-RU'),unit:'тренировок',secondary:'',open:()=>onOpenHistory('crossfit')});

  return <main className="tab-screen stats-screen stats-v17">
    <p className="eyebrow-dark">Сводка</p><h1>Статистика</h1>
    <button className="rank-summary-card" onClick={onOpenMembers}><div><small>Сезон {season.name}. День {season.day} из {season.total}</small><strong>{profile?.points||0} баллов</strong></div><div><span>Рейтинг</span><b>{profile?.rank?'#'+profile.rank:'—'} <em>из {memberCount}</em></b></div><i>›</i></button>
    <div className="range-tabs">{ranges.map(item=><button key={item[0]} className={range===item[0]?'active':''} onClick={()=>setRange(item[0])}>{item[1]}</button>)}</div>
    {range==='custom'&&<div className="custom-range"><label><span>От</span><input type="date" value={customStart} onChange={e=>setCustomStart(e.target.value)}/></label><label><span>До</span><input type="date" value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/></label></div>}
    <p className="range-caption">{formatDate(start)} — {formatDate(end)}</p>

    <div className="stats-grid-big stats-grid-v17">
      {gym>0&&<button type="button" className="gym-stat-card-v17 stat-wide photo-stat-card" onClick={()=>onOpenHistory('gym')}><img className="forma-card-image" src={gymPhoto} alt="" aria-hidden="true" loading="lazy" draggable="false"/><span><small>Тренажёрка</small><strong>{gym} тренировок</strong><em>Тоннаж {formatKg(tonnage)} кг · среднее {formatKg(avgTonnage)} кг / трен.</em></span><b>›</b></button>}
      {compact.map((card,index)=><V17StatCard key={card.key} {...card} onClick={card.open} wide={compact.length%2===1&&index===compact.length-1}/>)}
      {Number(profile?.seriesCount||0)>0&&<article className="series-stat-card-v110 photo-stat-card"><img className="forma-card-image" src={seriesPhoto} alt="" aria-hidden="true" loading="lazy" draggable="false"/><small>Серии сезона</small><strong>{profile.seriesCount}</strong><em>закрыто полностью</em></article>}
      {!gym&&!compact.length&&!(profile?.seriesCount>0)&&<div className="empty-state stat-empty-v17">В выбранном периоде пока нет активности.</div>}
    </div>
    {desktop&&<DesktopNutrition userId={userId} profile={profile} onProfile={onProfile} summaryOnly/>}
  </main>;
}

function MembersV17({members,membersKnown,networkStatus,profile,previousTop5}){
  const following=useFollowing(profile?.id);
  const season=seasonMeta();
  const leaderboardRef=useRef(null);
  const [openId,setOpenId]=useState(null);
  const [events,setEvents]=useState({});
  const [loadingId,setLoadingId]=useState(null);
  const previousTheme=season.previousName==='лето'?'summer':season.previousName==='зима'?'winter':season.previousName==='весна'?'spring':'autumn';
  const visibleMembers=visibleRatedMembers(members);
  const previousVisible=(previousTop5||[]).filter(item=>Number(item.points)>0);

  useEffect(()=>{
    const list=leaderboardRef.current;if(!list)return;
    const timer=requestAnimationFrame(()=>{const me=list.querySelector('.leader-row.me');if(!me)return;list.scrollTop=Math.max(0,me.offsetTop-list.clientHeight/2+me.offsetHeight/2);});
    return ()=>cancelAnimationFrame(timer);
  },[visibleMembers.length,profile?.id]);

  async function toggle(member){
    if(openId===member.id){setOpenId(null);return;}
    setOpenId(member.id);
    if(member.series_count===null)return;
    setEvents(cur=>({...cur,[member.id]:[]}));
    setLoadingId(member.id);
    try{
      const {data,error}=await supabase.rpc('member_point_events',{p_user_id:member.id,p_limit:10});
      if(error)throw error;
      setEvents(cur=>({...cur,[member.id]:data||[]}));
    }catch(err){console.error('Forma member events failed',err);setEvents(cur=>({...cur,[member.id]:[]}));}
    finally{setLoadingId(null);}
  }

  return <main className="tab-screen members-screen members-v17">
    <div className="members-head"><div><p className="eyebrow-dark">Рейтинг</p><h1>Участники</h1></div><strong>{membersKnown?members.length:'—'}</strong></div>
    <section className="season-card"><strong>Сезон {season.name}</strong><span>День {season.day} из {season.total}</span></section>
    <p className="members-caption">{networkStatus==='online'?'Нажми на участника, чтобы увидеть его последние 10 начислений баллов.':membersKnown?'Последние сохранённые данные рейтинга.':'Рейтинг ещё не загружен. Подожди восстановления соединения.'}</p>
    <div className="leaderboard-scroll" ref={leaderboardRef}><div className="leaderboard">{!visibleMembers.length&&<div className="empty-state compact-empty">{membersKnown?'Участников с ненулевым рейтингом пока нет.':'Нет сохранённых данных участников.'}</div>}{visibleMembers.map(m=><div className="leader-item-v17" key={m.id}>
      <button type="button" className={'leader-row '+(m.id===profile?.id?'me':'')} onClick={()=>toggle(m)}>
        <span className="rank-place">{m.rank}</span><ProfileAvatar person={m} className="member-avatar"/><div><strong>{m.name}{m.id===profile?.id?' · вы':''}</strong><small>{m.rank===1?'Лидер сезона':'Место №'+m.rank}</small>{m.series_count!==null&&<em>Серий: {Number(m.series_count)||0}</em>}</div><b>★ {m.points||0}</b><i>{openId===m.id?'⌃':'⌄'}</i>
      </button>
      {openId===m.id&&<div className="member-events-v17">{m.id!==profile?.id&&<FollowSwitch actorId={m.id} following={following}/>}{m.series_count===null?<small>Активности скрыты участником.</small>:loadingId===m.id?<small>Загружаю начисления…</small>:!(events[m.id]||[]).length?<small>Начислений в этом сезоне пока нет.</small>:(events[m.id]||[]).map((event,index)=><div key={event.event_date+'-'+index}><span><strong>{formatDate(event.event_date,{day:'numeric',month:'short'})}</strong><small>{event.reason}</small></span><b className={Number(event.delta)>=0?'plus':'minus'}>{Number(event.delta)>=0?'+':''}{event.delta}</b></div>)}</div>}
    </div>)}</div></div>
    {members.some(m=>m.id!==profile?.id&&!visibleMembers.some(v=>v.id===m.id))&&<details className="glass-card" style={{padding:12,marginTop:12}}><summary>Другие участники</summary>{members.filter(m=>m.id!==profile?.id&&!visibleMembers.some(v=>v.id===m.id)).map(m=><div key={m.id}><strong>{m.name}</strong><FollowSwitch actorId={m.id} following={following}/></div>)}</details>}
    <section className={'previous-season previous-season-'+previousTheme}><header><small>Прошлый сезон</small><h2>Топ-5 · {season.previousName}</h2></header>{!previousVisible.length&&<div className="empty-state compact-empty">В прошлом сезоне пока нет данных.</div>}<div className="previous-season-list">{previousVisible.map(item=><div className={'previous-row '+(item.name===profile?.name?'me':'')} key={item.rank+'-'+item.name}><span>{item.rank}</span><ProfileAvatar person={members.find(member=>member.id===(item.user_id??item.id))??item} className="previous-avatar"/><strong>{item.name}{item.name===profile?.name?' · вы':''}{item.series_count!==null&&<em>Серий: {Number(item.series_count)||0}</em>}</strong><b>★ {item.points}</b></div>)}</div></section>
    <p className="inactive-rule">Аккаунты не удаляются. Если 45 дней нет активного дня, спортивная часть рейтинга становится 0. 15 000+ шагов считаются активным днём. Персональные штрафы могут уменьшать итоговый балл ниже нуля.</p>
  </main>;
}

const unreadRequests=new Map();
async function fetchUnread(owner){
  if(unreadRequests.has(owner))return unreadRequests.get(owner);
  const pending=(async()=>{
    await requireRemoteSession(owner);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
    try{
      const {data,error}=await supabase.rpc('forma_feed_unread_followed').abortSignal(controller.signal);
      if(error)throw error;
      return Number(data)||0;
    }finally{clearTimeout(timer);}
  })().finally(()=>{if(unreadRequests.get(owner)===pending)unreadRequests.delete(owner);});
  unreadRequests.set(owner,pending);
  return pending;
}
function FeedBell({userId,onOpen,icon='🔔',updateUnread=false}){
  const [count,setCount]=useState(0);
  useEffect(()=>{
    setCount(0);
    let active=true,busy=false;
    const load=async()=>{if(!active||busy||navigator.onLine===false)return;busy=true;try{
      const data=await fetchUnread(userId);if(active)setCount(data);
    }catch{}finally{busy=false;}};
    void load();
    const channel=supabase.channel('forma-feed-bell').on('postgres_changes',{event:'INSERT',schema:'public',table:'feed_events'},load).subscribe();
    const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void load();},30000);
    window.addEventListener('online',load);window.addEventListener('forma:session-recovered',load);
    return()=>{active=false;clearInterval(timer);window.removeEventListener('online',load);window.removeEventListener('forma:session-recovered',load);supabase.removeChannel(channel);};
  },[userId]);
  const unread=count+(updateUnread?1:0);
  return <button className="feed-bell" onClick={onOpen} aria-label="Лента"><span>{icon}</span>{unread>0&&<b>{unread>99?'99+':unread}</b>}</button>;
}
function FeedEventCard({event,userId,following}){
  const [menu,setMenu]=useState(false),press=useRef(null),timer=useRef(null);
  const canFollow=!!event.actor_id&&event.actor_id!==userId;
  function clearPress(){clearTimeout(timer.current);timer.current=null;press.current=null;}
  useEffect(()=>()=>clearPress(),[]);
  const copy=feedEventCopy(event),meta=activityMeta(event.activity_type),p=event.payload||{};
  return <article className={'feed-event '+event.event_type} onContextMenu={e=>{if(canFollow){e.preventDefault();clearPress();setMenu(true);}}} onTouchStart={e=>{if(!canFollow||menu||e.touches.length!==1)return;const t=e.touches[0];press.current={x:t.clientX,y:t.clientY};clearTimeout(timer.current);timer.current=setTimeout(()=>{if(press.current)setMenu(true);},500);}} onTouchMove={e=>{const t=e.touches[0];if(press.current&&t&&(Math.abs(t.clientX-press.current.x)>10||Math.abs(t.clientY-press.current.y)>10))clearPress();}} onTouchEnd={clearPress} onTouchCancel={clearPress}><span className={'feed-event-icon '+(meta?.accent||'')}>{event.event_type==='new_user'?'👋':event.event_type==='gps_started'?'●':event.event_type==='gps_finished'?'✓':<ActivityGlyph type={event.activity_type} className={meta?.accent||''}/>}</span><div><strong>{copy.title}</strong><p>{copy.body}</p><small>{feedEventDateLabel(event)}</small>{event.event_type==='gps_finished'&&Number(p.avg_speed||0)>0&&<em>Средняя {Number(p.avg_speed).toFixed(1)} км/ч</em>}{menu&&canFollow&&<div className="glass-card" style={{padding:8,marginTop:8}}><FollowSwitch actorId={event.actor_id} following={following}/><button type="button" className="secondary-dark" onClick={()=>setMenu(false)}>Закрыть</button></div>}</div></article>;
}
const DEFAULT_FEED_SETTINGS={inapp_new_user:true,inapp_gps:true,inapp_activity:true,push_enabled:true,push_new_user:true,push_gps:true,push_activity:true};

function FeedScreen({userId,appUpdate}){
  const notice=appUpdate?.notice;
  const following=useFollowing(userId);
  const [followed,setFollowed]=useState(false),[dismissed,setDismissed]=useState(null);
  const noticeKey=notice?.status==='available'?'update-'+notice.manifest.versionCode:notice?.status==='incompatible'?'incompatible':null;
  const showNotice=!STORE_BUILD&&Capacitor.getPlatform()==='android'&&noticeKey&&dismissed!==noticeKey&&!readDismissedNotice(globalThis.localStorage,userId,noticeKey);
  function dismissNotice(){if(!noticeKey)return;saveDismissedNotice(globalThis.localStorage,userId,noticeKey);setDismissed(noticeKey);if(notice?.status==='available')appUpdate.acknowledge();}
  const {events,status,retry}=useFeedEvents(userId,{followed});
  const [settings,setSettings]=useState(DEFAULT_FEED_SETTINGS),[settingsOpen,setSettingsOpen]=useState(false),[permission,setPermission]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    async function loadSettings(){
      const {data,error}=await supabase.from('notification_settings').select('*').eq('user_id',userId).maybeSingle().abortSignal(controller.signal);
      if(controller.signal.aborted||error)return;
      if(data)setSettings({...DEFAULT_FEED_SETTINGS,...data});
      else await supabase.from('notification_settings').upsert({user_id:userId,...DEFAULT_FEED_SETTINGS},{ignoreDuplicates:true}).abortSignal(controller.signal);
    }
    void loadSettings();
    return ()=>controller.abort();
  },[userId]);
  async function toggle(key){const next={...settings,[key]:!settings[key],user_id:userId,updated_at:new Date().toISOString()};setSettings(next);await supabase.from('notification_settings').upsert(next);}
  async function permit(){setPermission((await requestDeviceNotificationPermission())?'Разрешено':'Не разрешено');}
  return <main className="tab-screen feed-screen"><div className="feed-head"><div><p className="eyebrow-dark">Сообщество</p><h1>Лента</h1></div><button onClick={()=>setSettingsOpen(v=>!v)}>⚙</button></div>
    {settingsOpen&&<section className="glass-card feed-settings"><header><strong>Уведомления</strong><button onClick={permit}>Разрешить на телефоне</button></header>{permission&&<small>{permission}</small>}<div className="feed-setting-row"><span>Новые участники</span><button className={settings.inapp_new_user?'on':''} onClick={()=>toggle('inapp_new_user')}>{settings.inapp_new_user?'Вкл':'Выкл'}</button></div><div className="feed-setting-row"><span>GPS старт / финиш</span><button className={settings.inapp_gps?'on':''} onClick={()=>toggle('inapp_gps')}>{settings.inapp_gps?'Вкл':'Выкл'}</button></div><div className="feed-setting-row"><span>Сохранённые активности</span><button className={settings.inapp_activity?'on':''} onClick={()=>toggle('inapp_activity')}>{settings.inapp_activity?'Вкл':'Выкл'}</button></div><hr/><div className="feed-setting-row"><span>Уведомления на телефон</span><button className={settings.push_enabled?'on':''} onClick={()=>toggle('push_enabled')}>{settings.push_enabled?'Вкл':'Выкл'}</button></div>{settings.push_enabled&&<><div className="feed-setting-row minor"><span>Новые участники</span><button className={settings.push_new_user?'on':''} onClick={()=>toggle('push_new_user')}>{settings.push_new_user?'Вкл':'Выкл'}</button></div><div className="feed-setting-row minor"><span>GPS</span><button className={settings.push_gps?'on':''} onClick={()=>toggle('push_gps')}>{settings.push_gps?'Вкл':'Выкл'}</button></div><div className="feed-setting-row minor"><span>Обычные активности</span><button className={settings.push_activity?'on':''} onClick={()=>toggle('push_activity')}>{settings.push_activity?'Вкл':'Выкл'}</button></div></>}</section>}
    {showNotice&&<DismissibleNotice onDismiss={dismissNotice}>
      <header><strong>{notice?.status==='available'?'Новая версия FORMA '+notice.manifest.versionName:'Обновление FORMA'}</strong>
        <button type="button" disabled={appUpdate?.checking} onClick={()=>appUpdate?.check()}>{appUpdate?.checking?'Проверяю…':'Проверить'}</button></header>
      {appUpdate?.error&&<small role="status">{appUpdate.error}</small>}
      {notice?.status==='available'&&<><p>Обновление совместимо с установленной подписью. Не удаляй приложение: Android предложит установить новую версию поверх текущей.</p>
        <button type="button" className="secondary-dark" onClick={()=>{window.open(notice.apkUrl,'_blank','noopener,noreferrer');dismissNotice();}}>Скачать обновление</button></>}
      {notice?.status==='incompatible'&&<p role="status">Подписанный канал использует другой ключ. Не удаляй приложение: сначала нужно проверить безопасный перенос данных.</p>}
      {notice?.status==='current'&&<p>Установлена актуальная версия.</p>}
      {(!notice||['unknown','invalid','unknown-installed'].includes(notice.status))&&<p>Пока нет подтверждённой информации об обновлении.</p>}
    </DismissibleNotice>}
    <div className="feed-setting-row" style={{marginBottom:8}}><button type="button" className={!followed?'on':''} onClick={()=>setFollowed(false)}>Все</button><button type="button" className={followed?'on':''} onClick={()=>setFollowed(true)}>Мои подписки</button></div>
    <div className="feed-list">
      {status==='cached'&&<small role="status">Последние сохранённые события</small>}
      {status==='loading'&&!events.length&&<div className="empty-state" role="status">Загружаем ленту…</div>}
      {status==='error'&&<div className="empty-state"><p role="status">{events.length?'Показаны последние сохранённые события. Не удалось обновить ленту.':'Лента пока не загружалась. Не удалось связаться с базой.'}</p><button type="button" className="secondary-dark" onClick={retry}>Повторить загрузку</button></div>}
      {status==='ready'&&!events.length&&<div className="empty-state">В ленте пока тихо.</div>}
      {events.map(e=><FeedEventCard key={e.id} event={e} userId={userId} following={following}/>)}
    </div>
  </main>;
}
function FeedNotificationBridge({userId,isBoss,onOpenFeed}){
  const following=useFollowing(userId),followRef=useRef(following);followRef.current=following;
  useEffect(()=>{
    if(!userId)return;let alive=true,actionHandle;
    const channel=supabase.channel('forma-feed-device-'+userId).on('postgres_changes',{event:'INSERT',schema:'public',table:'feed_events'},async payload=>{
      const row=payload.new;if(!alive||!row||row.actor_id===userId)return;
      if(row.event_type!=='new_user'){
        if(!followRef.current.ready||!followRef.current.ids.includes(row.actor_id))return;
        try{if(!(await fetchFollowing(userId)).includes(row.actor_id)||!alive)return;}catch{return;}
      }
      const {data:settings}=await supabase.from('notification_settings').select('*').eq('user_id',userId).maybeSingle();
      if(settings?.push_enabled===false)return;const cat=feedCategory(row.event_type);if(cat==='new_user'&&(isBoss||settings?.push_new_user===false))return;if(cat==='gps'&&settings?.push_gps===false)return;if(cat==='activity'&&settings?.push_activity===false)return;
      const {data}=await supabase.rpc('feed_recent',{p_limit:25});const event=(data||[]).find(x=>x.id===row.id);if(!event)return;const copy=feedEventCopy(event),nid=Array.from(String(row.id)).reduce((a,c)=>(a*31+c.charCodeAt(0))|0,7);await showDeviceNotification(copy.title,copy.body,nid);
    }).subscribe();
    if(Capacitor.isNativePlatform())LocalNotifications.addListener('localNotificationActionPerformed',event=>{if(event.notification?.extra?.kind!=='admin')onOpenFeed();}).then(h=>{actionHandle=h;}).catch(()=>{});
    return()=>{alive=false;supabase.removeChannel(channel);actionHandle?.remove?.();};
  },[userId,isBoss]);
  return null;
}

