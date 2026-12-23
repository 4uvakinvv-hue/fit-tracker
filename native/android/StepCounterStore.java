package ru.forma.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.provider.Settings;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.NavigableMap;
import java.util.TreeMap;
import java.util.UUID;

/**
 * The WorkManager and foreground listener run in the default app process and
 * share a single synchronized ledger. A binding generation prevents an
 * in-flight sensor read from crossing accounts or an explicit logout.
 */
public final class StepCounterStore {
  private static final String ACTIVE="forma_step_counter_active_v2";
  private static final String PREFIX="forma_step_counter_v2_";
  private static final String KEY_USER="user";
  private static final String KEY_BINDING="binding";
  private static final String DAY_PREFIX="day_";

  public static final class Binding {
    final String user;
    final String generation;
    Binding(String user,String generation){this.user=user;this.generation=generation;}
  }

  public static final class Snapshot {
    public final String date;
    public final long counter;
    public final Integer todaySteps;
    public final NavigableMap<LocalDate,Integer> rows;
    Snapshot(LocalDate date,long counter,NavigableMap<LocalDate,Integer> rows){
      this.date=date.toString();this.counter=counter;
      this.rows=new TreeMap<>(rows);
      this.todaySteps=rows.get(date);
    }
  }

  private StepCounterStore(){}
  private static SharedPreferences active(Context c){return c.getSharedPreferences(ACTIVE,Context.MODE_PRIVATE);}
  private static SharedPreferences ledger(Context c,String user){return c.getSharedPreferences(PREFIX+user,Context.MODE_PRIVATE);}

  public static synchronized Binding activeBinding(Context context){
    SharedPreferences p=active(context);
    String user=p.getString(KEY_USER,null), generation=p.getString(KEY_BINDING,null);
    return user==null||generation==null?null:new Binding(user,generation);
  }

  public static synchronized Binding bind(Context c,String userId){
    // Supabase account UUID, never a credential.
    String user=UUID.fromString(userId).toString();
    Binding current=activeBinding(c);
    if(current!=null&&current.user.equals(user))return current;
    SharedPreferences p=ledger(c,user);
    // Keep old attributable observations for this account, but never let
    // cumulative deltas cover time spent signed out or under another account.
    StepCounterAccumulator state=load(p);
    state.resetForBinding(SystemClock.elapsedRealtimeNanos(),bootCount(c));
    save(p,state);
    Binding next=new Binding(user,UUID.randomUUID().toString());
    if(!active(c).edit().putString(KEY_USER,user).putString(KEY_BINDING,next.generation).commit()){
      throw new IllegalStateException("Could not save active step counter account");
    }
    return next;
  }

  public static synchronized void clearActiveUser(Context c,String requestedUser){
    Binding current=activeBinding(c);
    if(current==null||!current.user.equals(requestedUser))return;
    if(!active(c).edit().clear().commit())throw new IllegalStateException("Could not clear active step counter account");
  }

  private static boolean sameBinding(Context c,Binding binding){
    Binding current=activeBinding(c);
    return current!=null&&binding!=null&&current.user.equals(binding.user)&&current.generation.equals(binding.generation);
  }

  private static StepCounterAccumulator load(SharedPreferences p){
    StepCounterAccumulator a=new StepCounterAccumulator();
    a.lastCounter=p.getLong("counter",-1L);
    a.lastEventNanos=p.getLong("event_nanos",-1L);
    a.lastReceiptNanos=p.getLong("receipt_nanos",-1L);
    a.lastEventEpochMs=p.getLong("event_epoch",-1L);
    a.lastBoot=p.getInt("boot",StepCounterAccumulator.UNKNOWN_BOOT);
    String date=p.getString("event_date",null);
    try{if(date!=null)a.lastDate=LocalDate.parse(date);}catch(RuntimeException ignored){a.resetBaseline();}
    a.lastZone=p.getString("zone",null);
    a.bindingNanos=p.getLong("binding_nanos",-1L);
    a.bindingBoot=p.getInt("binding_boot",StepCounterAccumulator.UNKNOWN_BOOT);
    if(a.lastDate==null||a.lastZone==null||a.lastEventNanos<=0)a.resetBaseline();
    for(Map.Entry<String,?> entry:p.getAll().entrySet()){
      if(!entry.getKey().startsWith(DAY_PREFIX)||!(entry.getValue() instanceof Integer))continue;
      try{
        int steps=(Integer)entry.getValue();
        if(steps>=0)a.totals.put(LocalDate.parse(entry.getKey().substring(DAY_PREFIX.length())),steps);
      }catch(RuntimeException ignored){}
    }
    return a;
  }

  private static void save(SharedPreferences p,StepCounterAccumulator a){
    SharedPreferences.Editor e=p.edit()
      .putLong("binding_nanos",a.bindingNanos)
      .putInt("binding_boot",a.bindingBoot)
      .putLong("counter",a.lastCounter)
      .putLong("event_nanos",a.lastEventNanos)
      .putLong("receipt_nanos",a.lastReceiptNanos)
      .putLong("event_epoch",a.lastEventEpochMs)
      .putInt("boot",a.lastBoot)
      .putString("event_date",a.lastDate==null?null:a.lastDate.toString())
      .putString("zone",a.lastZone);
    for(String key:p.getAll().keySet()){
      if(key.startsWith(DAY_PREFIX)){
        try{if(!a.totals.containsKey(LocalDate.parse(key.substring(DAY_PREFIX.length()))))e.remove(key);}
        catch(RuntimeException ignored){e.remove(key);}
      }
    }
    for(Map.Entry<LocalDate,Integer> row:a.totals.entrySet()){
      String key=DAY_PREFIX+row.getKey();
      if(p.getInt(key,-1)!=row.getValue())e.putInt(key,row.getValue());
    }
    // Commit the baseline and day totals together. No baseline is advanced
    // unless the entire ledger state has been persisted.
    if(!e.commit())throw new IllegalStateException("Could not persist step counter");
  }

  private static Snapshot snapshot(StepCounterAccumulator a){
    LocalDate today=LocalDate.now();
    return new Snapshot(today,a.lastCounter,a.totals.subMap(today.minusDays(366),true,today,true));
  }

  private static int bootCount(Context c){
    try{return Settings.Global.getInt(c.getContentResolver(),Settings.Global.BOOT_COUNT,StepCounterAccumulator.UNKNOWN_BOOT);}
    catch(RuntimeException ignored){return StepCounterAccumulator.UNKNOWN_BOOT;}
  }

  public static synchronized Snapshot update(Context c,Binding binding,long counter,long eventNanos){
    if(!sameBinding(c,binding))return null;
    SharedPreferences p=ledger(c,binding.user);
    StepCounterAccumulator a=load(p);
    if(a.update(counter,eventNanos,SystemClock.elapsedRealtimeNanos(),System.currentTimeMillis(),bootCount(c),ZoneId.systemDefault()))save(p,a);
    return snapshot(a);
  }

  public static synchronized Snapshot read(Context c,Binding binding){
    if(!sameBinding(c,binding))return null;
    return snapshot(load(ledger(c,binding.user)));
  }
}
