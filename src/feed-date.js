// The event was delivered at created_at; that is not necessarily when training occurred.
// A SQL date is a calendar date, not UTC midnight. Format it without shifting time zones.
export function feedEventDateLabel(event, locale='ru-RU', timeZone=undefined) {
  const activityDate=event?.payload?.activity_date;
  if(['activity_saved','gps_finished'].includes(event?.event_type) && typeof activityDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(activityDate)){
    const date=new Date(activityDate+'T12:00:00Z');
    if(Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===activityDate)
      return new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(date);
  }
  const created=new Date(event?.created_at||'');
  if(!Number.isFinite(created.getTime()))return 'Дата неизвестна';
  const date=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',...(timeZone?{timeZone}:{})}).format(created);
  return event?.event_type==='activity_saved'?'Синхронизация: '+date:date;
}
