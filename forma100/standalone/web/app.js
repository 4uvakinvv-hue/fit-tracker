"use strict";
const C = globalThis.Core;
const app = document.querySelector("#app");
const nav = document.querySelector("#nav");
const routes = {today:"Сегодня", group:"Новости группы", day:"Мой день", stats:"Статистика", curator:"Диалог", profile:"Профиль"};
const routeOrder = Object.keys(routes);
const tiles = [["group","people","Новости группы","Что творит компания"],["day","calendar","Мой день","План и договорённости"],
  ["stats","chart","Статистика","Вес, КБЖУ и привычки"],["curator","dialog","Диалог","Написать куратору"]];
const memberRoute = /^member-[0-8]$/;
const key = "recompot.v1";
const manualKey = "recompot.manual.v1";
const legacyKey = "recompot.legacy.v07";
const fmt = new Intl.NumberFormat("ru", {maximumFractionDigits:1});
let state = read(key);
if (state?.mode === "demo") { state = read(manualKey); localStorage.removeItem(key); }
let legacy=read(legacyKey);
if (state?.accountId && !legacy && (Object.keys(state.entries ?? {}).length || state.messages?.length)) {
  legacy={accountId:state.accountId,entries:state.entries??{},messages:state.messages??[]};
  localStorage.setItem(legacyKey,JSON.stringify(legacy));
}
const ownLegacy=()=>legacy?.accountId===state?.accountId?legacy:null;

let live = null; let syncing = false; let syncNotice = "";
let view = route(location.hash.slice(1));
let selectedDate;
let photo = "";
let renderedDate;
let notice = "";
let saving = null;
let draft = "";
let draftId = null;
let mealResult = null;
let mealLoading = false;
let loginPending = false;
let loginInput = {email:"",password:""};
let loginNotice = "";
let swipeStart = null;
let tabTouch = null;
const editedForms = new WeakSet();
const serverReady = () => Boolean(live?.connected && live?.program);
const clockLabel = value => new Date(value).toLocaleString("ru-RU", {timeZone:"Europe/Moscow"});


function read(keyName) {
  try { return JSON.parse(localStorage.getItem(keyName)); } catch { return null; }
}
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
})[char]);
const now = () => C.localDate(new Date(), state?.zone ?? "Europe/Moscow");
const n = value => Number.isFinite(value) ? fmt.format(value) : "—";
const short = date => escape(date.split("-").reverse().join("."));
const selected = (a,b) => a === b ? " selected" : "";
const textInput = (label,name,value="",attrs="") =>
  '<label>' + escape(label) + '<input name="' + name + '" value="' + escape(value) + '" ' + attrs + '></label>';
const options = (label,name,choices,value) => '<label>' + escape(label) + '<select name="' + name + '">' +
  Object.entries(choices).map(([id,title])=>'<option value="'+id+'"'+selected(id,value)+'>'+escape(title)+'</option>').join("") + '</select></label>';
const boolean = (label,name,value) => options(label,name,{"":"Нет данных","yes":"Да","no":"Нет"},value == null ? "" : value ? "yes" : "no");
const tick = (label,name,on) => '<label class="check"><input type="checkbox" name="'+name+'"'+(on?" checked":"")+'>'+escape(label)+'</label>';
const button = (label,action,primary=false) => '<button type="button" data-action="'+action+'"'+(primary?' class="primary"':'')+'>'+label+'</button>';
const card = (title,content,extra="") => '<section class="card '+extra+'"><h2>'+title+'</h2>'+content+'</section>';
const form = (id,inner,submit) => '<form id="'+id+'"><div class="stack">'+inner+'<p class="form-error" aria-live="polite"></p><button class="primary">'+submit+'</button></div></form>';
function save() {
  const clean = JSON.parse(JSON.stringify(state));
  if (clean.accountId) {
    clean.entries={};
    clean.messages=[];
    clean.targets={};
    clean.workouts={};
  }
  clearImported(clean); clean.reports={};
  localStorage.setItem(key, JSON.stringify(clean));
  if (state?.mode === "manual") localStorage.setItem(manualKey, JSON.stringify(clean));
}
function route(id) {
  return Object.hasOwn(routes,id) || memberRoute.test(id) ? id : "today";
}
function go(id) {
  const next = route(id);
  if (next === view) return;
  const login = app.querySelector("#live-login");
  if (login) {
    loginInput = {email:login.elements.email.value,password:login.elements.password.value};
  }
  view = next;
  if (location.hash !== "#"+view) history.replaceState(null,"","#"+view);
  window.scrollTo(0,0);
  render();
}
function refreshActiveView() {
  if (loginPending || [...app.querySelectorAll("form")].some(f=>editedForms.has(f)||f.contains(document.activeElement))) {
    updateLoginForm();
    return;
  }
  render();
}
function labelDay(goal) {
  return goal.day >= 1 && goal.day <= 100 ? "День "+goal.day+" из 100 · "+goal.stage : goal.stage;
}
function macros(values) {
  return values ? values.map(n).join(" / ") + " г" : "—";
}
function factMacros(entry) {
  const values = [entry.protein,entry.fat,entry.carbs];
  if (state.macroUnit === "grams") return macros(values);
  if (!values.every(Number.isFinite)) return "—";
  const energy = values.map((value,index)=>value*(index===1?9:4));
  const total = energy.reduce((a,b)=>a+b,0);
  return total > 0 ? energy.map(value=>n(100*value/total)).join("/")+"%" : "—";
}
function source() {
  return live?.connected ? "FORMA · FatSecret" : "Ручной ввод";
}
function heading(title,sub) {
  return '<p class="eyebrow">'+escape(sub)+'</p><h1>'+escape(title)+'</h1>';
}
function getClosedReport(today) {
  const yesterday = C.shift(today,-1);
  const last = C.shift(state.start,99);
  const date = yesterday > last ? last : yesterday;
  if (state.accountId) {
    return C.serverReport(state,date,live?.reports);
  }
  return C.report(state,date);
}
function render() {
  const badge = document.querySelector("#mode");
  const activeTab = memberRoute.test(view) ? "group" : view;
  for (const tab of nav.children) {
    if (tab.dataset.action === "go:"+activeTab) tab.setAttribute("aria-current","page");
    else tab.removeAttribute("aria-current");
  }
  const today = now();
  renderedDate = today;
  if (!state) {
    badge.textContent = "";
    document.body.classList.remove("dashboard");
    if (view === "group") app.innerHTML = screenGroup(today,null,null);
    else if (memberRoute.test(view)) app.innerHTML = screenMember(today,null,Number(view.slice(7)));
    else app.innerHTML = heading(routes[view],"100 дней") + connectionCard() +
      (view === "profile" ? card("Ручной режим",profileForm()) : "");
    updateLoginForm(true);
    updateWidget(null);
    return;
  }
  badge.textContent = source();
  badge.className = state.mode === "demo" ? "demo" : "";
  document.body.classList.toggle("dashboard",view === "today");
  const goal = C.plan(state,today);
  const closed = getClosedReport(today);
  save();
  const model = boardModel(today,goal,closed);
  const screens = {today:screenToday,day:screenDay,group:screenGroup,stats:screenStats,curator:screenCurator,profile:screenProfile};
  const body = memberRoute.test(view) ? screenMember(today,closed,Number(view.slice(7))) : screens[view](today,goal,closed,model);
  app.innerHTML = (notice ? '<p class="card" role="status">'+escape(notice)+'</p>' : "") + body;
  updateLoginForm(true);
  const scale = app.querySelector(".weight-axis");
  if (scale) {
    scale.style.setProperty("--actual",100*model.progress.currentAt+"%");
    scale.style.setProperty("--interim",100*model.progress.interimAt+"%");
  }
  notice = "";
  updateWidget(model);
}
function planMacros(goal) {
  return state.macroUnit === "grams" ? macros(goal.macros) : goal.ratio.join("/")+"%";
}
function boardModel(today,goal,closed) {
  const progress = C.weightProgress(state,today);
  const group = closed ? C.highlights(closed.group, closed.goal.day) : [];
  const entry=state.entries[today]||{}; const actual = live?.steps?.find(x=>x.date===today); const sessions=live?.sessions?.filter(x=>x.date===today)||[];
  const next = goal.day < 1 ? 1 : goal.day < 15 ? 15 : [28,42,56,70,84,98].find(day => day >= goal.day);
  const checkpoint = goal.day < 1 ? "Старт "+short(state.start) :
    next === goal.day ? "Сегодня контрольная точка" :
    next ? "До контрольной точки · "+(next-goal.day)+" дн." : goal.day <= 100 ? "До завершения · "+(100-goal.day)+" дн." : "Программа завершена";
  return {progress, group, groupPreview:C.participantRoster().slice(0,3).map(({id,name})=>({id,name})), checkpoint, demo:false, actual: {kcal:entry.kcal??null, protein:entry.protein??null, fat:entry.fat??null, carbs:entry.carbs??null, steps:actual?.steps??null, workouts:live?.connected&&Array.isArray(live.sessions)?sessions.length:null}, sync:syncNotice|| (live?.lastSyncedAt?"FatSecret: "+new Date(live.lastSyncedAt).toLocaleString("ru-RU"):"Нет свежей синхронизации"),
    subtitle:goal.day >= 1 && goal.day <= 100 ? "День "+goal.day+" из 100 · "+(state.accountId && live?.program?.cycle?.status!=="verified" ? "Цикл не подтверждён" : C.cycles[goal.cycle].label+" цикл") : goal.stage,
    brief:closed?.comment ?? (state.accountId&&live?.reportsUnavailable?"Серверный отчёт недоступен. Повторим синхронизацию.":"Запиши утренний вес и питание. Первый разбор появится после закрытия дня."),
    stamp:closed ? ("За "+short(closed.date)+(closed.commentSource==="chatgpt"?" · AI":closed.commentSource==="rules"?" · Авторазбор":"")) : state.accountId&&live?.reportsUnavailable?"Отчёт недоступен":"Начало программы",
    kcal:goal.kcal, macros:planMacros(goal), grams:state.macroUnit==="grams",
    promises:[state.agreements.vegetables && (goal.day <= 14 ? "Овощи ×1" : "Овощи ×2"), state.agreements.snacks && "Без бессистемных перекусов",state.agreements.diary && "Записать всё съеденное"].filter(Boolean)};
}
function weightCard(model) {
  const p = model.progress;
  const hint = p.remaining == null ? "Добавь утренний вес, чтобы увидеть прогресс."
    : p.remaining === 0 ? "Финальная цель достигнута."
    : "До "+(p.active===p.final?"финальной":"промежуточной")+" цели осталось "+n(p.remaining)+" кг";
  const scale = p.currentAt == null ? "" :
    '<div class="weight-axis '+(p.lost<0?'away-axis':'')+'" aria-label="Шкала веса, текущая отметка '+n(p.current)+' кг"><i class="track"></i><i class="filled"></i><i class="interim-mark"></i><i class="actual-mark"></i></div>'+
    '<div class="axis-labels"><span><b>'+n(p.start)+' кг</b><small>Старт</small></span><span><b>'+n(p.interim)+' кг</b><small>Промежуточная цель</small></span><span><b>'+
    n(p.final)+' кг</b><small>Финальная цель</small></span></div>';
  return '<section class="board-card hero"><div class="hero-head"><div class="board-logo">FORMA <span>100%</span></div></div><small>'+escape(model.subtitle)+'</small>'+
    '<h2>Мой прогресс</h2><div class="weight-line"><strong>'+(p.current == null ? "—" : new Intl.NumberFormat("ru", {minimumFractionDigits:1,maximumFractionDigits:1}).format(p.current)+" кг")+'</strong>'+
    (p.percent == null ? "" : '<span class="goal-badge" aria-label="До активной цели пройдено '+p.percent+' процентов">◔ '+p.percent+'%</span>')+'</div>'+
    (p.lost==null ? "" : '<p class="'+(p.lost < 0 ? 'away' : 'toward')+'">'+(p.lost < 0 ? "От старта +" : "Снижено ")+n(Math.abs(p.lost))+' кг'+(p.currentDate?' · вес от '+short(p.currentDate):'')+'</p>')+scale+
    '<p class="goal-note">'+icon("target")+escape(hint)+'</p></section>';
}
function icon(name) { return '<img class="board-icon" src="art/icon_'+name+'.png" alt="">'; }
function coachCard(model) {
  return '<section class="board-card board-coach"><div class="card-head">' + icon('crown') + '<div><h2>Куратор</h2><small>'+escape(model.stamp)+'</small></div></div>'+
    '<div class="coach-body"><img class="coach-photo" src="art/hood.webp" alt="Куратор в капюшоне"><p class="coach-copy">'+escape(model.brief)+'</p></div><div class="promise-list">'+(model.promises.length ? '<b>Договорённости</b><p>'+model.promises.map(escape).join(" · ")+'</p>' : "")+'</div></section>';
}
function avatar(member, large=false) {
  return '<img class="avatar'+(large?' member-portrait':'')+'" src="art/member_'+member.id+'.webp" alt="'+(large?escape(member.name):'')+'">';
}
function rosterTile(member) {
  return '<button type="button" class="news-tile roster-tile" data-action="go:member-'+member.id+'">'+
    '<span class="news-head">'+avatar(member)+'<b>'+escape(member.name)+'</b></span>'+
    '<span class="news-copy">'+escape(member.habit)+'</span></button>';
}
function memberTile(member) {
  const loss = member.loss > 0 ? '↓ '+n(member.loss)+' кг' : member.loss < 0 ? '↑ '+n(-member.loss)+' кг' : '0 кг';
  return '<button type="button" class="news-tile" data-action="go:member-'+member.id+'">'+
    '<span class="news-head">'+avatar(member)+'<span><b>'+escape(member.name)+'</b><small>'+n(member.weight)+' кг · <em class="'+(member.loss<0?'away':'toward')+'">'+loss+'</em></small></span></span>'+
    '<progress value="'+member.progress+'" max="100" aria-label="Прогресс участника"></progress>'+
    '<span class="news-copy">'+escape(member.event)+'</span><small>'+escape(member.coach)+'</small>'+(member.dialogue?'<span class="news-copy">'+escape(member.dialogue)+'</span>':"")+'</button>';
}
function screenToday(today,goal,closed,model) {
  const shortcuts = tiles.map(([route,symbol,label,desc])=>'<button type="button" data-action="go:'+route+'">'+icon(symbol)+'<span><b>'+label+'</b><small>'+desc+'</small></span><span aria-hidden="true">›</span></button>').join("");
  return weightCard(model)+coachCard(model)+actualCard(model)+
    '<section class="board-card news-board"><h2 class="news-title">' + icon('people') + 'Новости группы</h2>'+
      '<div class="news-grid">'+(model.group.length ? model.group.map(memberTile) : C.participantRoster().slice(0,3).map(rosterTile)).join("")+'</div>'+
      '</section><div class="board-nav">'+shortcuts+'</div><button type="button" class="day-band" data-action="go:day">' + icon('cutlery') + '<span><b>'+escape(
        model.kcal ? "Сегодня: "+n(model.kcal)+" ккал · БЖУ "+model.macros : "Сегодня: калораж ждёт согласования")+'</b><small>'+
        escape(model.checkpoint)+'</small></span><span aria-hidden="true">›</span></button>';
}
function profileForm() {
  return form("profile-form",textInput("Имя","name",state?.name ?? live?.name ?? "","required maxlength=30") +
    textInput("Дата начала программы","start",state?.start ?? now(),'type="date" required') +
    textInput("Часовой пояс","zone",state?.zone ?? "Europe/Moscow","required maxlength=60") +
    (state?.accountId ? "" : options("Исходный цикл","cycle",Object.fromEntries(Object.entries(C.cycles).map(([id,c])=>[id,c.label])),state?.baseCycle ?? "light")) +
    options("Род обращения к тебе","speechGender",C.speechGenders,state?.speechGender ?? "neutral"),
    state ? "Сохранить профиль" : "Создать программу");
}
function screenDay(today,goal,closed) {
  const date = selectedDate ?? today;
  const e = state.accountId ? (live?.program?.habits?.[date] ?? ownLegacy()?.entries?.[date] ?? {}) : (state.entries[date] ?? {});
  const nutrition = card("План на сегодня",'<div class="grid metrics"><div><small>Энергия</small><strong>'+n(goal.kcal)+'</strong>ккал</div><div><small>Б/Ж/У</small><strong>'+escape(planMacros(goal))+'</strong></div></div><div class="actions">'+
    button(state.macroUnit === "grams" ? "Показать проценты" : "Показать граммы","toggleMacros")+'</div>');
  const check = state.accountId ? null : C.review(state,today) ?? closed?.checkpoint;
  return heading("Мой день",labelDay(goal))+nutrition+(state.accountId ? targetCard(goal) : "")+
    (check ? card("Контрольная точка",'<p>'+escape(check.text)+'</p>') : "")+
    (!state.accountId&&C.refeed(state,today)?card("Рефид",'<p>Можно обсудить рефид. Текущий план действует до согласования.</p>'):"")+
    card("Договорённости",Object.entries(C.agreementLabels).filter(([id])=>state.agreements[id]).map(([id,title])=>'<p>'+escape(id === "vegetables" && goal.day <= 14 ? "Овощи минимум в одном приёме пищи" : title)+'</p>').join("")+
    '<div class="actions">'+button("Изменить договорённости","go:profile")+'</div>')+
    (state.accountId ? mealCard(date) : "")+
    card("Дневник",form("diary",textInput("Дата записи","date",date,'type="date" required max="'+today+'"')+
      '<div class="grid fields">'+[
        ["Утренний вес, кг","weight",0.1,500],["Калории, ккал","kcal",0,30000],["Белки, г","protein",0,2000],
        ["Жиры, г","fat",0,2000],["Углеводы, г","carbs",0,3000],["Приёмов с овощами","vegetables",0,30],
        ["Перекусов","snacks",0,30],["Клетчатка, г","fiber",0,300]
      ].map(([label,id,min,max])=>textInput(label,id,e[id],'type="number" step="any" min="'+min+'" max="'+max+'"')).join("")+
      '</div>'+tick("Дневник за день заполнен","complete",e.complete)+
      '<div class="grid">'+boolean("Три основных приёма","meals",e.meals)+boolean("Алкоголь","alcohol",e.alcohol)+boolean("Без экрана за едой","mindful",e.mindful)+boolean("Был рефид","refeed",e.refeed)+'</div>'+
      '<div class="grid">'+tick("Сладкое или выпечка","sweets",e.sweets)+tick("Фастфуд","fastFood",e.fastFood)+'</div>'+
      options("Обстоятельства","context",{normal:"Обычный день",flex:"Праздник или поездка",hold:"Болезнь, стресс или самочувствие",overeating:"Эпизод потери контроля"},e.context ?? "normal")+
      '<label>Продукты и приёмы пищи<textarea name="food" maxlength="1500" rows="2">'+escape(e.food)+'</textarea></label>',
      "Сохранить день"));
}
function screenGroup(today,goal,closed) {
  const group = closed?.group ?? C.participantRoster();
  const introduction=localStorage.getItem("forma100.group.intro") === (state?.accountId??"manual") ? "" :
    card("Знакомство с группой",'<p>В группе девять вымышленных персонажей. Их истории развиваются на протяжении программы.</p>'+
      button("Понятно","groupIntroSeen"));
  return heading("Новости группы",closed ? short(closed.date) : goal ? labelDay(goal) : "Участники")+introduction+
    '<div class="group-grid">'+group.map(closed ? memberTile : rosterTile).join("")+'</div>';
}
function screenMember(today,closed,id) {
  const member = !state ? C.participantRoster()[id] : state.accountId
    ? C.serverMember(state,id,live?.reports) : closed ? C.participantFeed(state,closed.date)[id] : C.participantRoster()[id];
  return '<div class="actions">'+button("К новостям группы","go:group")+'</div>'+
    heading(member.name,member.gender === "female" ? "Виртуальная участница" : "Виртуальный участник")+
    card("О себе",avatar(member,true)+'<p>'+escape(member.habit)+'</p>'+
      (member.profession ? '<p>'+escape(member.profession)+' · '+n(member.age)+' лет</p><p>'+escape(member.family)+'</p><p>'+escape(member.reason)+'</p><p class="muted">Трудная ситуация · '+escape(member.trigger)+'</p>' : ""))+
    (member.history.length ? card("Прогресс",'<p>Старт '+n(member.initial)+' кг · сейчас '+n(member.weight)+' кг · цель '+n(member.goal)+' кг</p>'+
    '<progress value="'+member.progress+'" max="100" aria-label="Прогресс к цели"></progress><p>Соблюдение договорённостей · '+n(member.adherence)+(member.adherence==null?"":"% дней")+'</p>') : "")+
    card("История",member.history.length ? '<ul class="entries">'+[...member.history].reverse().map(event=>'<li><b>'+short(event.date)+'</b><p>'+
    escape(event.event)+'</p><p class="muted">'+escape(event.coach)+'</p>'+(event.dialogue?'<p>'+escape(event.dialogue)+'</p>':"")+'</li>').join("")+'</ul>' : '<p>Пока без событий.</p>');
}
function weeklyWeightCard(today) {
  const periods=[0,7].map(offset=>Array.from({length:7},(_,index)=>state.entries[C.shift(today,-1-offset-index)]?.weight).filter(Number.isFinite));
  const means=periods.map(period=>period.length?period.reduce((total,weight)=>total+weight,0)/period.length:null);
  const values=means.map((mean,index)=>n(mean)+" кг · "+periods[index].length+"/7 записей");
  const enough=periods.every(period=>period.length>=5);
  return card("Две завершённые недели",'<p>Последние семь дней · '+values[0]+'</p><p>Предыдущие семь дней · '+values[1]+'</p>'+
    (enough?'<p>Разница средних · '+n(means[0]-means[1])+' кг</p>':'<p class="muted">Для сравнения нужно минимум пять взвешиваний в каждой неделе.</p>'));
}
function screenStats(today,goal) {
  const dates = Object.keys(state.entries).filter(d=>d>=state.start && C.dayNumber(state.start,d)<=100).sort().reverse();
  const progress = C.weightProgress(state,today);
  const delta = progress.lost == null ? NaN : -progress.lost;
  const habits = dates.map(d=>C.checks(state.entries[d],C.plan(state,d)));
  return heading("Статистика",labelDay(goal))+card("БЖУ",button(state.macroUnit === "grams" ? "Показать проценты" : "Показать граммы","toggleMacros"))+
    card("Вес",'<div class="grid metrics"><div><small>Последняя запись, кг</small><strong>'+n(progress.current)+'</strong></div><div><small>От старта, кг</small><strong>'+n(delta)+'</strong></div></div>')+
    weeklyWeightCard(today)+
    card("Привычки",Object.entries(C.agreementLabels).map(([id,title])=>'<p>'+title+' · '+habits.filter(h=>h[id]===true).length+' / '+habits.filter(h=>h[id]!==undefined).length+'</p>').join(""))+
    card("История",dates.length ? '<ul class="entries">'+dates.map(d=>{const e=state.entries[d];return '<li><strong>'+short(d)+'</strong><p>Вес '+n(e.weight)+' кг · '+n(e.kcal)+' ккал · Б/Ж/У '+factMacros(e)+'</p><small>Овощи '+n(e.vegetables)+' · перекусы '+n(e.snacks)+' · клетчатка '+n(e.fiber)+'</small></li>';}).join("")+'</ul>' : '<p>Пока нет записей.</p>');
}
function targetCard(goal) {
  const targets = live?.program?.targets ?? [];
  const proposal = targets.find(t => t.status === "pending");
  const labels = {accepted:"Принято",edited:"Изменено",rejected:"Отклонено",pending:"На согласовании"};
  const history = targets.map(t =>
    '<li><strong>'+short(t.checkpoint)+' · '+escape(labels[t.status])+'</strong><p>'+
    n(t.approved ?? t.proposed)+' ккал'+(t.effective_on?" · с "+short(t.effective_on):"")+'</p><small>'+escape(t.rationale)+'</small></li>').join("");
  return card("Согласованный калораж",'<p><b>'+n(goal.kcal)+' ккал</b></p>'+
    (proposal ? '<p>'+escape(proposal.rationale)+'</p>'+form("target-decision",
      '<input type="hidden" name="id" value="'+escape(proposal.id)+'">'+
      options("Решение","decision",{accepted:"Принять",edited:"Утвердить своё значение",rejected:"Отклонить"},"accepted")+
      textInput("Предложено, ккал","kcal",proposal.proposed,'type="number" min="1" max="12000"'),"Сохранить решение") : "")+
    (history ? '<details><summary>История согласований</summary><ul class="entries">'+history+'</ul></details>' : ""));
}
function mealCard(date) {
  const result = mealResult?.date === date ? mealResult : null;
  const labels = {breakfast:"Завтрак",lunch:"Обед",dinner:"Ужин",snack:"Перекусы",unknown:"Без категории"};
  let contents = mealLoading ? "<p>Получаю записи…</p>" : "";
  if (result?.error) contents += "<p>"+escape(result.error)+"</p>";
  else if (result) contents += Object.entries(labels).map(([key,label]) => {
    const entries = result.entries.filter(entry => entry.meal===key);
    if (!entries.length) return "";
    return '<h3>'+label+'</h3><ul class="entries">'+entries.map(e =>
      '<li><b>'+escape(e.name??"Название отсутствует")+'</b><p>'+escape(e.portion??"")+
      (e.units == null ? "" : ' · '+n(e.units)+' порц.')+'</p><small>'+n(e.calories)+' ккал · Б/Ж/У '+n(e.protein)+
      ' / '+n(e.fat)+' / '+n(e.carbohydrate)+' г · клетчатка '+n(e.fiber)+' г</small></li>').join("")+'</ul>';
  }).join("") || "<p>За эту дату записей нет.</p>";
  return card("Продукты из FatSecret",contents+button(result?"Обновить":"Загрузить продукты","mealDetails"),"fatsecret-meals");
}
function screenCurator(today,goal,closed) {
  const oldMessages=ownLegacy()?.messages??[];
  const oldHistory=oldMessages.length?'<details class="card"><summary>История на устройстве · версия 0.7</summary>'+
    oldMessages.map(m=>'<p><strong>'+(m.role==="user"?"Вы":"Автоответ 0.7")+'</strong> '+escape(m.text)+'</p>').join("")+'</details>':"";
  const statuses={queued:"В очереди",processing:"Куратор готовит ответ",failed:"Ответ не получен. Можно отправить вопрос повторно."};
  return heading("Куратор",labelDay(goal))+oldHistory+
    (closed ? card("Разбор дня",'<p>'+escape(closed.comment)+'</p>',"lead") : "")+
    (live?.program?.turns ?? []).map(t => card("Вы",'<p class="bubble">'+escape(t.prompt)+'</p><small>'+escape(clockLabel(t.created_at))+'</small>')+
      (t.reply ? card("Куратор",'<p class="bubble">'+escape(t.reply)+'</p>') : '<p class="muted" role="status">'+escape(statuses[t.status]??"")+'</p>')).join("")+
    (serverReady() ? card("Диалог",form("message",'<label>Сообщение куратору<textarea name="message" required maxlength="3000" rows="3">'+escape(draft)+'</textarea></label>',"Отправить")) :
      card("Диалог",'<p>Для диалога подключи аккаунт FORMA. Ответ появится после обработки запроса.</p>'+button("Открыть профиль","go:profile")));
}
function screenProfile(today,goal) {
  const native = Boolean(window.AndroidBoard);
  const goals = state.goals ?? {interim:91,final:85};
  const targets = Object.entries(state.targets).sort().map(([date,kcal])=>'<p>'+short(date)+' · '+n(kcal)+' ккал</p>').join("");
  const training = Object.entries(state.workouts).sort().map(([date,cycle])=>'<p>'+short(date)+' · '+C.cycles[cycle].label+'</p>').join("");
  return heading("Профиль",state.name) + card("Программа",profileForm())+
    (state.baseline ? card("Стартовый вес", "<p><b>"+n(state.baseline.weight)+" кг</b> · "+short(state.baseline.date)+" · "+escape(state.baseline.source)+"</p><p class=\"muted\">Зафиксирован один раз, ежедневная синхронизация не меняет старт.</p>") : "")+
    card("Цели веса",form("goals",textInput("Промежуточная цель, кг","interim",goals.interim,"type=number min=1 max=500 step=0.1 required")+
    textInput("Финальная цель, кг","final",goals.final,"type=number min=1 max=500 step=0.1 required"),"Сохранить цели"))+
    (state.accountId ? targetCard(goal) : card("Согласованный калораж",(targets||'<p>На калибровке действует 2400 ккал. С 15-го дня нужен согласованный план.</p>')+
      form("target",textInput("Действует с","date",today > C.shift(state.start,14) ? today : C.shift(state.start,14),'type="date" required')+
        textInput("Калораж, ккал","value","","type=number min=1 max=30000 required")+tick("Калораж согласован","confirmed",false),"Утвердить план")))+
    (state.accountId ? card("Тренировочный режим",'<p>'+escape(live?.program?.cycle?.status==="verified" ? C.cycles[goal.cycle].label+" блок FORMA" : "Нет подтверждённого блока FORMA. Текущие пропорции сохранены.")+'</p>') :
      card("Выполненная тренировка",(training||"")+form("workout",textInput("Дата тренировки","date",today,'type="date" required max="'+today+'"')+
      options("Цикл", "cycle",Object.fromEntries(Object.entries(C.cycles).map(([id,c])=>[id,c.label])),goal.cycle),"Записать тренировку")))+
    card("Договорённости",form("agreements",Object.entries(C.agreementLabels).map(([id,title])=>tick(title,id,state.agreements[id])).join(""),"Сохранить"))+
    (state.mode==="manual" ? card("Стартовая фотография",native ?
      '<p>Хранится внутри приложения на этом телефоне.</p>'+(photo?'<img class="photo" alt="Стартовая фотография" src="'+photo+'">':'')+
      '<div class="actions">'+button(photo?"Заменить":"Выбрать фото","photo",true)+(photo?button("Удалить","deletePhoto"):"")+'</div>' :
      '<p>Выбрать и сохранить фото можно в Android-версии.</p>') : "")+
    connectionCard();
}
function updateWidget(model) {
  // Do not overwrite a newer background report while restoring authentication.
  if(state?.accountId&&!live?.connected)return;
  window.AndroidBoard?.sync(JSON.stringify({model,date:now(),zone:state?.zone??"Europe/Moscow",accountId:state?.accountId??null,refreshedAt:live?.receivedAt??Date.now(),config:state?{...state.goals,baseCycle:state.baseCycle,workouts:state.workouts,targets:state.targets,agreements:state.agreements,grams:state.macroUnit==="grams"}:null}));
}
function post(action,input) {
  if (!serverReady()) throw new Error("Сервер недоступен. Обнови данные и попробуй снова.");
  if (saving) throw new Error("Предыдущая запись ещё сохраняется.");
  saving=action;
  window.AndroidBoard.writeProgram(JSON.stringify({p_action:action,p_input:input}));
}
window.receiveWrite = result => {
  const action=saving;
  saving=null;
  if (result?.error) {
    const field=app.querySelector(".form-error");
    if (field) field.textContent=result.error;
    else { notice=result.error; render(); }
    return;
  }
  if (result?.program && live) live.program=result.program;
  if (action==="message") { draft=""; draftId=null; }
  if (live) mergeLive(live);
  notice=action==="message" ? "Сообщение в очереди." : "Сохранено.";
  render();
};
window.receiveMeals = result => {
  mealLoading=false;
  mealResult=result;
  const panel=app.querySelector(".fatsecret-meals");
  if (panel && view==="day" && result.date===(selectedDate??now())) panel.outerHTML=mealCard(result.date);
};
app.addEventListener("input",event=>{
  if (event.target.form) editedForms.add(event.target.form);
  if (event.target.matches("#message textarea")) {
    if (draft!==event.target.value && !saving) draftId=null;
    draft=event.target.value;
  }
});
app.addEventListener("change",event=>{
  if (event.target.form) editedForms.add(event.target.form);
  if (event.target.matches("#diary [name=date]") && C.validDate(event.target.value)) {
    const data = new FormData(event.target.form);
    if (Object.keys(state.entries[data.get("date")] ?? {}).length === 0 && data.get("date") === selectedDate) return;
    selectedDate = data.get("date");
    render();
  }
});
app.addEventListener("touchstart",event=>{
  const touch = event.touches[0];
  swipeStart = event.touches.length === 1 && !event.target.closest("input,select,textarea,label,[contenteditable]")
    ? {id:touch.identifier,x:touch.clientX,y:touch.clientY} : null;
},{passive:true});
app.addEventListener("touchcancel",()=>{ swipeStart=null; });
app.addEventListener("touchend",event=>{
  const start = swipeStart;
  swipeStart=null;
  if (!start || event.touches.length) return;
  const end = [...event.changedTouches].find(t=>t.identifier===start.id);
  if (!end) return;
  const dx = end.clientX-start.x, dy = end.clientY-start.y;
  if (Math.abs(dx)<55 || Math.abs(dx)<Math.abs(dy)*1.45) return;
  const step = dx < 0 ? 1 : -1;
  const next = memberRoute.test(view)
    ? (Number(view.slice(7))+step)
    : routeOrder[routeOrder.indexOf(view)+step];
  if (typeof next === "number" ? next<0 || next>8 : !next) return;
  event.preventDefault();
  go(typeof next === "number" ? "member-"+next : next);
},{passive:false});
nav.addEventListener("pointerdown",event=>{
  const tab=event.target.closest("button");
  tabTouch=event.pointerType==="touch" && tab
    ? {id:event.pointerId,tab,x:event.clientX,y:event.clientY} : null;
});
nav.addEventListener("pointercancel",()=>{tabTouch=null;});
nav.addEventListener("pointerup",event=>{
  const start=tabTouch;
  tabTouch=null;
  if (!start || start.id!==event.pointerId || start.tab!==event.target.closest("button")) return;
  if (Math.hypot(event.clientX-start.x,event.clientY-start.y)<=12) go(start.tab.dataset.action.slice(3));
});
document.addEventListener("click",event=>{
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (!action) return;
  if (action.startsWith("go:")) { go(action.slice(3)); return; }
  if (action === "toggleMacros") { state.macroUnit = state.macroUnit === "grams" ? "percent" : "grams"; render(); return; }
  if (action === "syncLive") { requestLive(); return; }
  if (action === "groupIntroSeen") {
    localStorage.setItem("forma100.group.intro",state?.accountId??"manual");
    render();
    return;
  }
  if (action === "mealDetails" && !mealLoading && live?.connected) {
    mealLoading=true;
    const date=selectedDate??now();
    app.querySelector(".fatsecret-meals").outerHTML=mealCard(date);
    window.AndroidBoard.readMeals(date);
    return;
  }
  if (action === "logoutLive") { if(confirm("Выйти из FORMA и удалить локальные данные программы с этого устройства?")) window.AndroidBoard?.logoutLive(); return; }

  if (action === "photo") window.AndroidBoard?.pickPhoto();
  if (action === "deletePhoto" && confirm("Удалить стартовую фотографию?")) window.AndroidBoard?.deletePhoto();
});
app.addEventListener("submit",event=>{
  event.preventDefault();
  const f = event.target;
  const data = new FormData(f);
  const date = data.get("date");
  const optionalNumber = id => data.get(id)==="" ? null : Number(data.get(id));
  const tri = id => data.get(id)==="" ? null : data.get(id)==="yes";
  try {
    switch(f.getAttribute("id")) {
      case "live-login": {
        if (loginPending) return;
        loginInput={email:String(data.get("email")??""),password:String(data.get("password")??"")};
        loginPending=true;
        loginNotice="";
        updateLoginForm();
        window.AndroidBoard.loginLive(loginInput.email.trim(),loginInput.password);
        return;
      }
      case "profile-form": {
        const name = data.get("name").trim();
        if (!name) throw new Error("Введите имя");
        const profile = C.create(name,live?.baseline?.measured_on??data.get("start"),live?.baseline?"Europe/Moscow":data.get("zone").trim());
        const gender = data.get("speechGender");
        if (Object.hasOwn(C.speechGenders,gender)) profile.speechGender = gender;
        if (state && profile.start !== state.start && Object.keys(state.entries).length &&
          !confirm("Пересчитать дни программы с новой даты старта? Даты записей сохранятся.")) return;
        state = state ? {...state,name:profile.name,start:profile.start,zone:profile.zone,baseCycle:data.get("cycle")??state.baseCycle,speechGender:profile.speechGender} :
          {...profile,baseCycle:data.get("cycle")};
        if (live?.userId) { state.accountId=live.userId; mergeLive(live); }
        C.invalidate(state);
        selectedDate = undefined;
        notice = "Профиль сохранён.";
        break;
      }
      case "diary":
        if (!C.validDate(date) || date > now()) throw new Error("Выбери сегодняшний или прошедший день");
        clearImported(state);
        const observation={weight:optionalNumber("weight"),kcal:optionalNumber("kcal"),protein:optionalNumber("protein"),
          fat:optionalNumber("fat"),carbs:optionalNumber("carbs"),vegetables:optionalNumber("vegetables"),snacks:optionalNumber("snacks"),
          fiber:optionalNumber("fiber"),complete:data.has("complete"),meals:tri("meals"),alcohol:tri("alcohol"),
          mindful:tri("mindful"),refeed:tri("refeed"), sweets:data.has("sweets"),fastFood:data.has("fastFood"),
          context:data.get("context"),food:data.get("food").trim()};
        if (state.accountId) {
          selectedDate=date;
          post("habit",{day:date,observation});
          return;
        }
        C.editEntry(state,date,observation);
        selectedDate = date;
        notice = "Дневник сохранён.";
        if(live)mergeLive(live);
        break;
      case "goals": {
        const interim = optionalNumber("interim");
        const final = optionalNumber("final");
        if (!(final > 0 && interim > final && interim <= 500)) throw new Error("Финальная цель должна быть ниже промежуточной");
        if (state.accountId) { post("settings",{goals:{interim,final}}); return; }
        state.goals = {interim,final};
        notice = "Цели сохранены.";
        break;
      }
      case "target-decision":
        post("target",{id:data.get("id"),decision:data.get("decision"),kcal:optionalNumber("kcal")});
        return;
      case "target": {
        const day = C.dayNumber(state.start,date);
        if (!C.validDate(date) || day < 15 || day > 100 || !data.has("confirmed")) throw new Error("Выбери дату с 15-го по 100-й день и отметь согласование");
        state.targets[date] = Number(data.get("value"));
        C.invalidate(state);
        notice = "План сохранён.";
        break;
      }
      case "workout":
        if (!C.validDate(date) || date > now()) throw new Error("Укажи дату выполненной тренировки");
        state.workouts[date] = data.get("cycle");
        C.invalidate(state);
        notice = "Цикл начнёт действовать со следующего дня.";
        break;
      case "agreements": {
        const agreements=Object.fromEntries(Object.keys(C.agreementLabels).map(id=>[id,data.has(id)]));
        if (state.accountId) { post("settings",{agreements}); return; }
        state.agreements=agreements;
        C.invalidate(state);
        notice="Договорённости сохранены.";
        break;
      }
      case "message": {
        const message=data.get("message").trim();
        if (!message) throw new Error("Введите сообщение");
        if (!draftId) draftId=crypto.randomUUID();
        post("message",{message,id:draftId});
        return;
      }
      default: return;
    }
    save();
    render();
  } catch(error) {
    f.querySelector(".form-error").textContent = error.message;
  }
});
window.showSection = go;
window.receivePhoto = uri => {
  const next = /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(uri) ? uri : "";
  if (next===photo) return;
  photo=next;
  if (view==="profile") refreshActiveView();
};
window.refreshBoard = () => {
  if (renderedDate !== now()) {
    if (!app.querySelector("#diary") || !editedForms.has(app.querySelector("#diary"))) selectedDate=undefined;
    refreshActiveView();
  }
};
window.refreshLive = requestLive;
window.addEventListener("hashchange",()=>go(location.hash.slice(1)));
window.addEventListener("visibilitychange",()=>{if (!document.hidden) window.refreshBoard();});
setInterval(window.refreshBoard,15000);
function connectionCard(){
  if(!window.AndroidBoard) return card("Подключение FORMA","<p>Авторизация и синхронизация доступны в Android-версии. Здесь только ручной ввод.</p>");
  if(live?.connected) return card("Подключение FORMA","<p>Аккаунт подключён. "+escape(syncNotice)+"</p><div class='actions'>"+button("Обновить данные","syncLive")+button("Выйти","logoutLive")+"</div>");
  return card("Войти в FORMA", "<p>Используй тот же аккаунт, что в FORMA.</p>"+
    form("live-login",textInput("Email","email","",'type="email" required maxlength="320" autocomplete="username"')+
      textInput("Пароль","password","",'type="password" required maxlength="1024" autocomplete="current-password"'),"Войти")+
    '<p id="login-status" role="status"></p>');
}
function updateLoginForm(restore=false) {
  const f=app.querySelector("#live-login");
  if (!f) return;
  if (restore) {
    f.elements.email.value=loginInput.email;
    f.elements.password.value=loginInput.password;
  }
  f.querySelector("button").disabled=loginPending;
  f.querySelector(".form-error").textContent=loginNotice;
  app.querySelector("#login-status").textContent=loginPending ? "Входим в FORMA…" : loginNotice ? "" : syncNotice;
}
function actualCard(model){const a=model.actual;return card("Факт за сегодня",'<div class="grid metrics"><div><small>Калории</small><strong>'+n(a.kcal)+'</strong></div><div><small>Шаги / 10 000</small><strong>'+n(a.steps)+'</strong></div></div><p>БЖУ: '+n(a.protein)+' / '+n(a.fat)+' / '+n(a.carbs)+' г</p><p class="muted">'+escape(model.sync)+'</p>');}
function clearImported(target){
 for(const e of Object.values(target.entries||{})){
   for(const k of e.fatsecretFields||[]) {if(Object.hasOwn(e.fatsecretPrevious||{},k))e[k]=e.fatsecretPrevious[k];else delete e[k];}
   delete e.fatsecretFields;delete e.fatsecretPrevious;
   if(e.source==="FatSecret")delete e.source;
 }
}
function mergeLive(data){
 if(!state||!data.connected)return;
 if(state.accountId&&state.accountId!==data.userId)return;
 state.accountId=data.userId; C.lockBaseline(state,data.baseline,now()); clearImported(state);
 if (data.program) {
   const records={...ownLegacy()?.entries,...data.program.habits};
   state.entries=Object.fromEntries(Object.entries(records).map(([day,entry])=>[day,{...entry}]));
   state.agreements={...state.agreements,...data.program.settings?.agreements};
   state.goals=data.program.settings?.goals??state.goals;
   state.targets=Object.fromEntries((data.program.targets??[]).filter(t=>t.approved!=null&&t.effective_on).reverse()
     .map(t=>[t.effective_on,t.approved]));
   state.workouts={...state.workouts,...data.program.cycle?.days};
 }
 for(const d of data.days||[]){if(!C.validDate(d.date)||d.date<state.start||d.date>now())continue;
   const e=state.entries[d.date]||{}; const values={}, previous={};
   for(const [k,v] of Object.entries({weight:d.weight,kcal:d.calories,protein:d.protein,fat:d.fat,carbs:d.carbohydrate})){
     if(Number.isFinite(v)&&(k!=="weight"||v>0)&&!(k==="weight"&&Number.isFinite(e.weight))){values[k]=v;if(Object.hasOwn(e,k))previous[k]=e[k];}
   }
   if(Object.keys(values).length) C.editEntry(state,d.date,{...values,fatsecretFields:Object.keys(values),fatsecretPrevious:previous,source:"FatSecret"});
 }
 C.invalidate(state);
}
let lastRequest=0;
function requestLive(){if(!window.AndroidBoard||syncing||loginPending)return;syncing=true;lastRequest=Date.now();window.AndroidBoard.refreshLive();}
window.receiveLive = data => {
 const openedSession=data.connected && (!live?.connected || live.userId!==data.userId);
 syncing=false;
 if(loginPending&&!data.loginResult&&!data.loggedOut)return;
 if(data.loginResult){
   loginPending=false;
   loginNotice=data.error??"";
   if(data.error){updateLoginForm();return;}
   loginInput={email:"",password:""};
 }
 if(data.loggedOut){state=null;live=null;legacy=null;loginPending=false;loginInput={email:"",password:""};loginNotice="";localStorage.removeItem("forma100.group.intro");localStorage.removeItem(legacyKey);draft="";draftId=null;mealResult=null;localStorage.removeItem(key);localStorage.removeItem(manualKey);syncNotice="Вы вышли";render();return;}
 if(data.error){syncNotice=data.error;refreshActiveView();return;}
 if(data.connected){if(state?.accountId && state.accountId!==data.userId){state=null;legacy=null;localStorage.removeItem(legacyKey);localStorage.removeItem(key);localStorage.removeItem(manualKey);}
   if(!state&&data.baseline?.measured_on&&C.validDate(data.baseline.measured_on)) {state=C.create(data.name||"Участник",data.baseline.measured_on,"Europe/Moscow");state.accountId=data.userId;state.mode="live";}
   if(state&&data.baseline?.measured_on&&C.validDate(data.baseline.measured_on)){state.start=data.baseline.measured_on;state.zone="Europe/Moscow";}
   if(data.reportsUnavailable&&live?.reports)data.reports=live.reports;
   if(!data.program&&live?.userId===data.userId&&live.program) data.program=live.program;
   data.receivedAt=Date.now();live=data;syncNotice=data.fatsecretConnected&&data.lastSyncedAt?"FatSecret: "+new Date(data.lastSyncedAt).toLocaleString("ru-RU"):"FatSecret: нет свежих данных";
   mergeLive(data);
 }else{live=null;syncNotice="Войдите в аккаунт FORMA";if(state?.accountId){clearImported(state);C.invalidate(state);}}
 if(data.loginResult||openedSession)render();
 else refreshActiveView();
};
setInterval(()=>{
  if (document.hidden || saving || !live?.connected) return;
  const queued=view==="curator" && live.program?.turns?.some(t=>["queued","processing"].includes(t.status));
  if (Date.now()-lastRequest>(queued?25000:300000)) requestLive();
},15000);
nav.innerHTML=routeOrder.map(id=>'<button type="button" data-action="go:'+id+'">'+(id==="group"?"Группа":routes[id])+'</button>').join("");
render();

requestLive();
