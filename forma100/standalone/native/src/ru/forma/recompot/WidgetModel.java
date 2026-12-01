package ru.forma.recompot;

import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Iterator;
import java.util.Locale;

/** Pure mapping for the background job. Never invent missing observations. */
final class WidgetModel {
    private static double clamp(double x){return Math.max(0,Math.min(1,x));}
    private static Object number(double d){return Double.isFinite(d)?d:JSONObject.NULL;}
    private static JSONObject dateRow(JSONArray rows,String date){if(rows==null)return new JSONObject();for(int i=0;i<rows.length();i++){JSONObject r=rows.optJSONObject(i);if(r!=null&&date.equals(r.optString("date")))return r;}return new JSONObject();}
    private static String lastKey(JSONObject values,String date,boolean exclusive){String best="";if(values!=null){Iterator<String> it=values.keys();while(it.hasNext()){String k=it.next();if(k.compareTo(best)>0&&(exclusive?k.compareTo(date)<0:k.compareTo(date)<=0))best=k;}}return best;}
    static JSONObject update(JSONObject cache,JSONObject data) throws Exception {
        JSONObject model=cache.optJSONObject("model"),config=cache.optJSONObject("config"),baseline=data.optJSONObject("baseline");
        if(model==null||config==null||baseline==null)throw new IllegalStateException("missing config or baseline");
        String zone="Europe/Moscow"; LocalDate today=LocalDate.now(ZoneId.of(zone));String date=today.toString();
        LocalDate start=LocalDate.parse(baseline.getString("measured_on"));int day=(int)ChronoUnit.DAYS.between(start,today)+1;
        double initial=baseline.getDouble("weight_kg"), current=initial; String measured=start.toString();
        JSONObject oldProgress=model.optJSONObject("progress");
        if(oldProgress!=null&&oldProgress.optString("currentDate").compareTo(measured)>=0&&oldProgress.optString("currentDate").compareTo(date)<=0&&Double.isFinite(oldProgress.optDouble("current"))){current=oldProgress.optDouble("current");measured=oldProgress.optString("currentDate");}
        JSONArray days=data.optJSONArray("days");if(days!=null)for(int i=0;i<days.length();i++){JSONObject row=days.optJSONObject(i);if(row==null)continue;String d=row.optString("date");double w=row.optDouble("weight");if(d.compareTo(measured)>=0&&d.compareTo(date)<=0&&w>0&&w<=500){current=w;measured=d;}}
        JSONObject program=data.optJSONObject("program");
        JSONObject settings=program==null?null:program.optJSONObject("settings");
        JSONObject goals=settings==null?null:settings.optJSONObject("goals");
        if(goals!=null){config.put("interim",goals.optDouble("interim",91)).put("final",goals.optDouble("final",85));}
        JSONObject habits=program==null?null:program.optJSONObject("habits");
        if(habits!=null){
            Iterator<String> dates=habits.keys();
            while(dates.hasNext()){
                String observed=dates.next();
                JSONObject h=habits.optJSONObject(observed);
                double weight=h==null?Double.NaN:h.optDouble("weight");
                if(observed.compareTo(measured)>0&&observed.compareTo(date)<=0&&weight>0&&weight<=500){current=weight;measured=observed;}
            }
        }
        double interim=config.optDouble("interim",91),last=config.optDouble("final",85),active=current<=interim?last:interim;
        JSONObject progress=new JSONObject().put("start",initial).put("startDate",start.toString()).put("current",current).put("currentDate",measured).put("interim",interim).put("final",last).put("active",active).put("lost",Math.round((initial-current)*10)/10.0).put("remaining",Math.round(Math.max(0,current-active)*10)/10.0).put("interimAt",initial>last?clamp((initial-interim)/(initial-last)):JSONObject.NULL).put("currentAt",initial>last?clamp((initial-current)/(initial-last)):JSONObject.NULL).put("percent",initial>active?Math.round(100*clamp((initial-current)/(initial-active))):current<=active?100:JSONObject.NULL);
        JSONObject facts=dateRow(days,date),steps=dateRow(data.optJSONArray("steps"),date);int sessions=0;JSONArray ss=data.optJSONArray("sessions");if(ss!=null)for(int i=0;i<ss.length();i++)if(date.equals(ss.optJSONObject(i).optString("date")))sessions++;
        JSONObject actual=new JSONObject().put("kcal",facts.opt("calories")!=null?facts.opt("calories"):JSONObject.NULL).put("protein",number(facts.optDouble("protein"))).put("fat",number(facts.optDouble("fat"))).put("carbs",number(facts.optDouble("carbohydrate"))).put("steps",number(steps.optDouble("steps"))).put("workouts",ss==null?JSONObject.NULL:sessions);
        String cycle=config.optString("baseCycle","light");JSONObject workouts=config.optJSONObject("workouts");JSONObject timeline=program==null?null:program.optJSONObject("cycle");if(timeline!=null&&timeline.optJSONObject("days")!=null)workouts=timeline.optJSONObject("days");String wd=lastKey(workouts,date,true);if(!wd.isEmpty())cycle=workouts.optString(wd,cycle);
        int p=cycle.equals("heavy")?35:cycle.equals("medium")?30:25,f=30,c=100-p-f;String cycleLabel=cycle.equals("heavy")?"Тяжёлый":cycle.equals("medium")?"Средний":"Лёгкий";
        JSONObject targets=config.optJSONObject("targets");String target=lastKey(targets,date,false);double kcal=day>=1&&day<=100?(program!=null?program.optDouble("kcal",2400):target.isEmpty()?2400:targets.optDouble(target,2400)):Double.NaN;
        if(timeline==null||!"verified".equals(timeline.optString("status")))cycleLabel="Цикл не подтверждён";else cycleLabel+=" цикл";
        String macros=config.optBoolean("grams")&&Double.isFinite(kcal)?String.format(Locale.ROOT,"%.0f / %.0f / %.0f г",kcal*p/400,kcal*f/900,kcal*c/400):p+"/"+f+"/"+c+"%";
        model.put("progress",progress).put("actual",actual).put("kcal",number(kcal)).put("macros",macros).put("subtitle",day<1?"До старта":day>100?"Программа завершена":"День "+day+" из 100 · "+cycleLabel).put("sync",data.isNull("lastSyncedAt")||!data.has("lastSyncedAt")?"FatSecret: нет свежих данных":"FatSecret: "+data.optString("lastSyncedAt").replace('T',' ').replace("+00:00"," UTC")).put("checkpoint",day==15?"Согласовать калораж основного цикла":day>100?"Программа завершена":"План дня · без автоматических корректировок");
        JSONObject agreements=settings==null?null:settings.optJSONObject("agreements");
        if(agreements==null)agreements=config.optJSONObject("agreements");
        JSONArray promises=new JSONArray();
        if(agreements!=null){
            if(agreements.optBoolean("vegetables"))promises.put(day<=14?"Овощи каждый день":"Овощи в двух приёмах");
            if(agreements.optBoolean("snacks",true))promises.put("Без бессистемных перекусов");
            if(agreements.optBoolean("diary"))promises.put("Записать всё съеденное");
        }
        model.put("promises",promises);
        JSONArray reports=data.optJSONArray("reports");JSONObject report=reports==null?null:reports.optJSONObject(0);
        if(report!=null){String rd=report.getString("report_day");model.put("brief",report.getString("curator_text")).put("stamp","За "+rd+" · "+("chatgpt".equals(report.optString("curator_source"))?"AI":"Авторазбор"));JSONArray group=report.getJSONArray("participants"),highlights=new JSONArray();int offset=(Math.max(0,report.optInt("program_day")-1)+5)%9;for(int i=0;i<3;i++)highlights.put(group.getJSONObject((offset+i)%9));model.put("group",highlights);}
        else if(data.optBoolean("reportsUnavailable")){model.put("stamp","Отчёт недоступен · предыдущие данные");}
        else {model.put("brief","Первый разбор появится после завершения дня.").put("stamp","Начало программы").put("group",new JSONArray());}
        return cache.put("model",model).put("config",config).put("date",date).put("zone",zone).put("refreshedAt",System.currentTimeMillis());
    }
}
