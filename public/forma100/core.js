/* Platform-independent program rules. Calendar keys are ISO dates. */
(function (root) {
  "use strict";
  const DAY = 86400000;
  const cycles = {
    light: {label: "Лёгкий", ratio: [25, 30, 45]},
    medium: {label: "Средний", ratio: [30, 30, 40]},
    heavy: {label: "Тяжёлый", ratio: [35, 30, 35]}
  };
  const speechGenders = {neutral:"Нейтрально",male:"Мужской",female:"Женский"};
  const people = [
    ["Алексей", "Заранее собирает обед", 0.88, 93, 86, "male"],
    ["Игорь", "Работает по сменам", 0.49, 98, 91, "male"],
    ["Максим", "Часто обедает вне дома", 0.68, 95, 87, "male"],
    ["Лена", "Планирует покупки на неделю", 0.83, 76, 71, "female"],
    ["Илья", "Обедает по расписанию", 0.79, 96, 90, "male"],
    ["Марина", "В будни ест между встречами", 0.65, 83, 78, "female"],
    ["Роман", "Часто ездит в командировки", 0.60, 101, 95, "male"],
    ["Ника", "Устаёт готовить после работы", 0.51, 82, 76, "female"],
    ["Денис", "Пишет список покупок уже в магазине", 0.37, 94, 89, "male"]
  ];
  const agreementLabels = {
    diary: "Заполнить дневник", target: "Согласованное КБЖУ ±10%",
    vegetables: "Овощи в двух приёмах пищи", meals: "Завтрак, обед, ужин",
    alcohol: "Без алкоголя", snacks: "Без бессистемных перекусов", mindful: "Есть без экрана и работы"
  };
  const keys = Object.keys(agreementLabels);
  const shift = (date, by) => new Date(Date.parse(date) + by * DAY).toISOString().slice(0, 10);
  const dayNumber = (start, date) => Math.round((Date.parse(date) - Date.parse(start)) / DAY) + 1;
  function validDate(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(Date.parse(value)) && shift(value, 0) === value;
  }
  function localDate(now, zone) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(now);
    return ["year", "month", "day"].map(key => parts.find(part => part.type === key).value).join("-");
  }
  function create(name, start, zone = "Europe/Moscow", mode = "manual") {
    if (!validDate(start)) throw new Error("Проверь дату старта");
    localDate(new Date(), zone);
    return {name, start, zone, mode, baseCycle: "light", entries: {}, targets: {}, workouts: {},
      reports: {}, revision: 0, messages: [], goals: {interim:null, final:null}, macroUnit: "percent", speechGender:"neutral", agreements: Object.fromEntries(keys.map(key => [key, true]))};
  }
  function plan(state, date) {
    const day = dayNumber(state.start, date);
    const workout = Object.keys(state.workouts).sort().reverse().find(d => d < date);
    const cycle = workout ? state.workouts[workout] : state.baseCycle;
    const target = Object.keys(state.targets).sort().reverse().find(d => d <= date);
    const kcal = day > 14 && target ? state.targets[target] : 2400;
    const [p, f, c] = cycles[cycle].ratio;
    return {day, stage: day < 1 ? "До старта" : day <= 14 ? "Калибровка" : day <= 98 ? "Основной цикл" : "Программа завершена",
      cycle, ratio: cycles[cycle].ratio, kcal: day >= 1 && day <= 98 ? kcal : null,
      macros: kcal && day >= 1 && day <= 98 ? [kcal * p / 400, kcal * f / 900, kcal * c / 400] : null};
  }
  function checks(entry, goal) {
    if (!entry) return {};
    const numbers = [entry.kcal, entry.protein, entry.fat, entry.carbs];
    const complete = entry.complete === true;
    const close = (value, target) => Math.abs(value - target) <= target * 0.1 + 1e-8;
    return {
      diary: complete ? true : undefined,
      target: complete && goal.macros && numbers.every(Number.isFinite)
        ? numbers.every((value, index) => close(value, [goal.kcal, ...goal.macros][index])) : undefined,
      vegetables: Number.isFinite(entry.vegetables) ? entry.vegetables >= (goal.day >= 1 && goal.day <= 14 ? 1 : 2) : undefined,
      meals: entry.meals ?? undefined, alcohol: entry.alcohol == null ? undefined : !entry.alcohol,
      snacks: Number.isFinite(entry.snacks) && entry.snacks === 0 ? true : undefined, mindful: entry.mindful ?? undefined
    };
  }
  function editEntry(state, date, values) {
    if (!validDate(date)) throw new Error("Проверь дату записи");
    state.entries[date] = {...state.entries[date], ...values};
    invalidate(state);
  }
  function invalidate(state) {
    state.revision += 1;
    state.reports = {};
  }
  function review(state, date) {
    const goal = plan(state, date);
    if (goal.day === 15) return {status: "confirm", text: "Согласовать стартовый калораж основного цикла."};
    if (goal.day < 28 || goal.day % 14 || goal.day > 98) return null;
    const window = Array.from({length: 14}, (_, i) => shift(date, -i - 1));
    const records = window.map(d => state.entries[d]);
    const weights = groups => groups.map(e => e?.weight).filter(Number.isFinite);
    const recent = weights(records.slice(0,7));
    const previous = weights(records.slice(7));
    if (recent.length < 5 || previous.length < 5 ||
        records.some((e,i) => !e || e.context !== "normal" || checks(e,plan(state,window[i])).target !== true)) {
      return {status: "hold", text: "Сохраняем план до разбора данных и обстоятельств."};
    }
    const average = values => values.reduce((sum,value) => sum + value,0)/values.length;
    const loss = Math.round((average(previous)-average(recent))*1000);
    if (Math.abs(loss)>1500) return {status:"hold", text:"Проверь обстоятельства, которые могли повлиять на массу жидкости."};
    if (loss > 400) return {status: "keep", loss, text: "Сохранить согласованный калораж."};
    const percent = loss < 300 ? 5 : 2.5;
    return {status: "review", loss, percent, text: "Кандидат на −" + percent + "% после обсуждения."};
  }
  function refeed(state, date) {
    const goal = plan(state, date);
    if (goal.day < 45 || goal.day > 98 || !goal.kcal) return false;
    if (Object.keys(state.entries).some(d => state.entries[d].refeed === true
      && dayNumber(d, date) >= 1 && dayNumber(d, date) <= 14)) return false;
    const days = Array.from({length: 8}, (_, i) => shift(date, -i - 1));
    const records = days.map(d => state.entries[d]);
    return Number.isFinite(records[0]?.weight) && Number.isFinite(records[7]?.weight)
      && Math.round((records[7].weight - records[0].weight) * 1000) < 300
      && records.every((e, i) => e?.context === "normal" && checks(e, plan(state, days[i])).target === true);
  }
  function rand(key) {
    let hash = 2166136261;
    for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
    return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
  }
  const round = value => Math.round(value * 10) / 10;
  // Initial weight is a fixed, dated measurement, separate from daily diary sync.
  function lockBaseline(state, record, today) {
    if (state.baseline || !record || !validDate(record.measured_on) || record.measured_on > today) return false;
    const weight = typeof record.weight_kg === "number" || (typeof record.weight_kg === "string" && record.weight_kg.trim() !== "") ? Number(record.weight_kg) : NaN;
    if (!Number.isFinite(weight) || weight <= 0 || weight > 500 || !["FatSecret","manual"].includes(record.source)) return false;
    state.baseline = {date:record.measured_on,weight,source:record.source};
    invalidate(state);
    return true;
  }
  function weightProgress(state, date) {
    const target = state.goals ?? {};
    const days = Object.keys(state.entries).sort().filter(d => d >= state.start && d <= date
      && Number.isFinite(state.entries[d].weight));
    const baseline = state.baseline && validDate(state.baseline.date) && state.baseline.date <= date && Number.isFinite(state.baseline.weight) && state.baseline.weight > 0 ? state.baseline : null;
    const currentDate = days.at(-1) ?? null;
    const useDaily = currentDate && (!baseline || currentDate >= baseline.date);
    const start = baseline?.weight ?? (days.length ? state.entries[days[0]].weight : null);
    const current = useDaily ? state.entries[currentDate].weight : baseline?.weight ?? null;
    const clamp = x => Math.min(1, Math.max(0, x));
    const onAxis = value => Number.isFinite(value) && Number.isFinite(target.final) && start > target.final ? clamp((start-value)/(start-target.final)) : null;
    const active = Number.isFinite(target.interim) && current != null && current > target.interim ? target.interim : target.final;
    return {start,current,...(baseline ? {currentDate:useDaily ? currentDate : baseline.date,startDate:baseline.date} : {}),interim:target.interim,final:target.final,active,
      lost: start == null ? null : round(start-current), remaining:current == null || !Number.isFinite(active) ? null : round(Math.max(0,current-active)),
      interimAt:start == null ? null : onAxis(target.interim), currentAt:current == null ? null : onAxis(current),
      percent: start == null || !Number.isFinite(active) ? null : start <= active ? (current <= active ? 100 : null)
        : Math.round(100 * clamp((start-current)/(start-active)))};
  }
  function storyEvents(gender) {
    const female = gender === "female";
    const ending = female ? "а" : "";
    return {
      steady: [
        ["Заранее собрал"+ending+" обед и добавил"+ending+" овощи к ужину.", "В холодильнике уже лежало решение. Удобно."],
        ["Разложил"+ending+" ужин по порциям до того, как "+(female ? "села" : "сел")+" есть.", "Голод пришёл, а ужин уже был готов. Хорошая сделка."],
        ["Оставил"+ending+" телефон на кухне и спокойно поел"+ending+".", "Телефон пережил разлуку. Ужин тоже."],
        ["Заполнил"+ending+" дневник сразу после ужина.", "Хороший ход. Вечером не пришлось играть в детектива."]
      ],
      missed: [
        ["После смены пропустил"+ending+" запись в дневнике.", "После поздней смены поможет записать хотя бы один приём пищи."],
        [female ? "В поездке зашла в фастфуд и сбилась с плана." : "В поездке зашёл в фастфуд и сбился с плана.", "Один дорожный обед не отменяет следующий нормальный приём пищи."],
        ["На празднике был торт, перекус добавился на автомате.", "Торт был в программе вечера. Второй круг — уже импровизация."],
        ["На встрече выпил"+ending+" алкоголь и поздно поужинал"+ending+".", "Следующее утро подойдёт для возвращения к обычному ритму."]
      ],
      recovery: [
        [female ? "После сложного дня вернулась к обычному завтраку." : "После сложного дня вернулся к обычному завтраку.", "Спокойное возвращение к режиму. Этого и ждали."],
        ["После поездки снова записал"+ending+" продукты и собрал"+ending+" обед.", "Обычный обед снова на месте. Вот это ход."],
        ["На следующий день поел"+ending+" по привычному расписанию.", "Обычный день после сложного — вполне достойная победа."],
        ["После праздника спланировал"+ending+" продукты на завтра.", "Небольшой шаг, который реально выполнить."]
      ]
    };
  }
  function lastMeal(gender) {
    if (gender === "female") return "когда ты поела в последний раз";
    if (gender === "male") return "когда ты поел в последний раз";
    return "когда был последний приём пищи";
  }
  function participantRoster() {
    return people.map(([name,habit,,initial,goal,gender],id)=>({id,name,habit,initial,goal,gender,history:[]}));
  }
  function participantFeed(state, date) {
    const day = Math.max(0, Math.min(98, dayNumber(state.start,date)));
    return people.map(([name,habit,rate,initial,goal,gender],id) => {
      const events = storyEvents(gender);
      const history = [];
      let previousMiss = false;
      let trend = initial;
      let adherence = 0;
      for (let i=1;i<=day;i++) {
        const eventDate = shift(state.start,i-1);
        const weekend = [0,6].includes(new Date(eventDate).getUTCDay());
        const rhythm = (rand(id+"/week/"+Math.ceil(i/7))-.5)*.24;
        const kept = rand(id+"/follow/"+i) < rate + rhythm - (weekend ? .12 : 0);
        const type = kept ? (previousMiss ? "recovery" : "steady") : "missed";
        const [event,coach] = events[type][Math.floor(rand(id+"/event/"+i)*events[type].length)];
        const missed = type === "missed";
        trend += kept ? -.045 - .055*rand(id+"/trend/"+i) : .015 + .03*rand(id+"/trend/"+i);
        const weight = round(trend + (rand(id+"/weight/"+i)-.5)*.7);
        if (kept) adherence++;
        history.push({date:eventDate,event,coach,kept,weight});
        previousMiss = missed;
      }
      const latest = history.at(-1);
      const weight = latest?.weight ?? initial;
      return {id,name,habit,initial,goal,gender,weight,loss:round(initial-weight),adherence:day ? Math.round(adherence/day*100) : null,
        progress: Math.max(0,Math.min(100,Math.round((initial-weight)/(initial-goal)*100))),
        event:latest?.event ?? habit,coach:latest?.coach ?? "История начнётся после первого дня.",history};
    });
  }
  function highlights(group, day) {
    if (!group.length) return [];
    const offset = (Math.max(0,day-1)+5) % group.length;
    return [...group.slice(offset),...group.slice(0,offset)].slice(0,3);
  }
  function comment(entry, result, day = 1, gender = "neutral") {
    if (entry?.context === "overeating") return "Сегодня просто вернись к обычным приёмам пищи. Вчерашний эпизод не нужно отрабатывать. Дай себе время прийти в себя.";
    if (entry?.context === "flex") return "У поездок и праздников свой ритм. Сегодня достаточно вернуться к одному привычному приёму пищи.";
    if (entry?.context === "hold") return "Сейчас важнее самочувствие. План оставляем как есть, питание держим регулярным.";
    if (!entry?.complete) return "Дневник пока собран не целиком. Когда будет возможность, допиши то, что помнишь.";
    const parts = [];
    if (result.target === true) parts.push("Вчера по КБЖУ всё чётко.");
    if (result.target === false) parts.push("Вчера КБЖУ ушло от плана. Сегодня вернись к обычным порциям.");
    if (result.vegetables === false && day <= 14) parts.push("Овощи сегодня добавь хотя бы к одному приёму пищи.");
    else if (result.vegetables === false) parts.push(["Овощи появлялись в режиме камео. Сегодня дай им две полноценные роли.", "Овощи отметились только раз. Сегодня добавь их к двум приёмам пищи.", "С овощами пока короткая встреча. Добавь их к обеду и ужину."][day % 3]);
    if (entry.snacks > 0) parts.push("Были перекусы. Если снова потянет, оцени голод и вспомни, "+lastMeal(gender)+". При физическом голоде поешь, а не терпи.");
    if (result.alcohol === false) parts.push("Был алкоголь. Сегодня вернись к договорённости.");
    if (entry.sweets || entry.fastFood) parts.push(["Сладкое или фастфуд вчера отметились. Сегодня пусть порцию выбираешь ты.", "Булочка умеет выглядеть как план. Держи под рукой нормальный обед.", "Сладкое и фастфуд вчера мелькнули. Сегодня заранее собери нормальный приём пищи."][day % 3]);
    if (parts.length === 1 && result.target === true) parts.push("Сохрани сочетание продуктов и приёмов пищи, которое помогло.");
    return parts.join(" ") || "Дневник заполнен. С него и начинается нормальный разбор, когда будет согласован план.";
  }
  function report(state, date) {
    if (state.reports[date]?.format === 4) return state.reports[date];
    const goal = plan(state, date);
    if (goal.day < 1 || goal.day > 98) return null;
    const entry = state.entries[date] ?? null;
    const previousWeight = state.entries[shift(date, -7)]?.weight;
    const result = checks(entry, goal);
    const group = participantFeed(state, date).map(({history,...participant}) => participant);
    return (state.reports[date] = {format:4,date, goal, entry, result, group,
      loss: Number.isFinite(entry?.weight) && Number.isFinite(previousWeight) ? Math.round((previousWeight - entry.weight) * 1000) : null,
      checkpoint: review(state, date), refeed: refeed(state, shift(date, 1)),
      comment: comment(entry, result, goal.day, state.speechGender), tomorrow: plan(state, shift(date, 1)),
      source: state.mode, version: state.revision});
  }
  // Server reports, not a local simulation, are canonical in connected mode.
  function serverReport(state, date, reports) {
    const row=(Array.isArray(reports)?reports:[]).filter(r=>validDate(r.report_day)&&r.report_day<=date&&r.report_day>=state.start&&Array.isArray(r.participants)&&r.participants.length===9&&typeof r.curator_text==="string").sort((a,b)=>b.report_day.localeCompare(a.report_day))[0];
    if(!row)return null;
    const local=report(state,row.report_day);
    if(!local)return null;
    return {...local,comment:row.curator_text,commentSource:row.curator_source,group:row.participants,generatedAt:row.ai_at||row.generated_at};
  }
  function serverMember(state,id,reports) {
    const initial=participantFeed(state,shift(state.start,-1))[id];
    const history=(Array.isArray(reports)?reports:[]).filter(r=>validDate(r.report_day)&&r.report_day>=state.start).slice().sort((a,b)=>a.report_day.localeCompare(b.report_day)).flatMap(r=>{const p=r.participants?.find(x=>x.id===id);return p?[{...p,date:r.report_day}]:[]});
    return {...initial,...(history.at(-1)??{}),history,adherence:history.length?Math.round(history.filter(x=>x.kept).length/history.length*100):null};
  }
  root.Core = {cycles, speechGenders, lastMeal, agreementLabels, shift, dayNumber, localDate, validDate, create, plan, checks,
    editEntry, invalidate, review, refeed, lockBaseline, weightProgress, participantFeed, participantRoster, highlights, comment, report, serverReport, serverMember};
})(typeof module === "object" ? module.exports : globalThis);
