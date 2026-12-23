package ru.forma.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import androidx.work.WorkManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.fitness.FitnessLocal;
import com.google.android.gms.fitness.LocalRecordingClient;
import com.google.android.gms.fitness.data.LocalBucket;
import com.google.android.gms.fitness.data.LocalDataPoint;
import com.google.android.gms.fitness.data.LocalDataSet;
import com.google.android.gms.fitness.data.LocalDataType;
import com.google.android.gms.fitness.data.LocalField;
import com.google.android.gms.fitness.request.LocalDataReadRequest;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

import java.util.concurrent.TimeUnit;
import java.util.UUID;

// Google owns data collection and daily aggregation; Forma never reads raw
// cumulative sensors/calculates deltas. Account boundaries exclude prior data.
@CapacitorPlugin(name="SystemSteps",permissions={@Permission(alias="activity",strings={Manifest.permission.ACTIVITY_RECOGNITION})})
public class SystemStepsPlugin extends Plugin {
  private static final String PREF="forma_system_recording_v1";
  private final Object lock=new Object();
  private long generation=0L;
  private boolean operation=false;
  private final Handler timer=new Handler(Looper.getMainLooper());
  private SharedPreferences prefs(){return getContext().getSharedPreferences(PREF,Context.MODE_PRIVATE);}
  private boolean granted(){return Build.VERSION.SDK_INT<29||ContextCompat.checkSelfPermission(getContext(),Manifest.permission.ACTIVITY_RECOGNITION)==PackageManager.PERMISSION_GRANTED;}
  private boolean available(){return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext(),LocalRecordingClient.LOCAL_RECORDING_CLIENT_MIN_VERSION_CODE)==ConnectionResult.SUCCESS;}
  private LocalRecordingClient client(){return FitnessLocal.getLocalRecordingClient(getContext());}
  @Override public void load(){
    // Retire the existing app-specific periodic sensor worker on upgrade.
    WorkManager.getInstance(getContext()).cancelUniqueWork("forma-native-step-counter");
  }
  @PluginMethod public void capability(PluginCall call){
    JSObject out=new JSObject();boolean ok=false;try{ok=available();}catch(Exception ignored){}
    out.put("available",ok);out.put("granted",granted());if(!ok)out.put("reason","google_play_services_missing_or_old");call.resolve(out);
  }
  @PluginMethod public void requestPermission(PluginCall call){if(granted()){permissionResult(call);return;}requestPermissionForAlias("activity",call,"permissionResult");}
  @PermissionCallback private void permissionResult(PluginCall call){JSObject out=new JSObject();out.put("granted",granted());call.resolve(out);}
  private boolean validUser(String user){try{UUID.fromString(user);return true;}catch(Exception e){return false;}}
  private boolean current(long gen,String user){synchronized(lock){return generation==gen&&user.equals(prefs().getString("owner",""));}}
  private void fail(PluginCall call,long gen,String text){synchronized(lock){if(generation!=gen||!operation)return;operation=false;generation++;}call.reject(text);}
  @PluginMethod public void stop(PluginCall call){
    String user=call.getString("userId","");
    synchronized(lock){
      if(!user.equals(prefs().getString("owner",""))){call.resolve();return;}
      final long stopGen=++generation;operation=true;prefs().edit().clear().commit();
      timer.postDelayed(()->{synchronized(lock){if(generation==stopGen&&operation){operation=false;generation++;call.resolve();}}},8000L);
      if(available())try{client().unsubscribe(LocalDataType.TYPE_STEP_COUNT_DELTA).addOnCompleteListener(t->{synchronized(lock){if(generation==stopGen&&operation){operation=false;call.resolve();}}});return;}catch(Exception ignored){}
      operation=false;call.resolve();
    }
  }
  @PluginMethod public void readDaily(PluginCall call){
    String user=call.getString("userId","");
    if(!validUser(user)||!granted()||!available()){call.reject("Recording unavailable or no permission");return;}
    final long gen;final boolean reset;
    synchronized(lock){
      if(operation){call.reject("Recording busy; retry later");return;}
      operation=true;gen=++generation;
      timer.postDelayed(()->fail(call,gen,"Recording timed out"),18000L);
      reset=!user.equals(prefs().getString("owner",""));
      if(reset)prefs().edit().clear().putString("owner",user).putLong("since",System.currentTimeMillis()).commit();
    }
    try{
      LocalRecordingClient rc=client();
      // On binding change close any former subscription first. Query cannot
      // return data from before the recorded binding instant.
      if(reset){rc.unsubscribe(LocalDataType.TYPE_STEP_COUNT_DELTA).addOnCompleteListener(t->subscribe(call,rc,gen,user));}
      else subscribe(call,rc,gen,user);
    }catch(Exception e){fail(call,gen,"Recording initiation failed");}
  }
  private void subscribe(PluginCall call,LocalRecordingClient rc,long gen,String user){
    if(!current(gen,user)){fail(call,gen,"Account changed");return;}
    try{rc.subscribe(LocalDataType.TYPE_STEP_COUNT_DELTA).addOnSuccessListener(unused->{
      if(!current(gen,user)){fail(call,gen,"Account changed");return;}
      long end=System.currentTimeMillis(),binding=prefs().getLong("since",end);
      ZoneId zone=ZoneId.systemDefault();LocalDate today=Instant.ofEpochMilli(end).atZone(zone).toLocalDate();
      LocalDate first=today.minusDays(8),bound=Instant.ofEpochMilli(binding).atZone(zone).toLocalDate();
      if(bound.isAfter(first))first=bound;
      readDay(call,rc,gen,user,zone,first,today,binding,end,new JSArray());
    }).addOnFailureListener(e->fail(call,gen,"Recording subscription failed"));}catch(Exception e){fail(call,gen,"Recording subscription failed");}
  }
  // Request one exact local calendar day at a time; the OS returns one
  // aggregate, even across daylight-saving changes. Empty bucket != zero.
  private void readDay(PluginCall call,LocalRecordingClient rc,long gen,String user,ZoneId zone,LocalDate day,LocalDate today,long binding,long end,JSArray samples){
    if(!current(gen,user)){fail(call,gen,"Account changed");return;}
    if(day.isAfter(today)){
      synchronized(lock){if(generation==gen)operation=false;}
      JSObject out=new JSObject();out.put("samples",samples);call.resolve(out);return;
    }
    long midnight=day.atStartOfDay(zone).toInstant().toEpochMilli();
    long start=Math.max(binding,midnight),stop=Math.min(end,day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli());
    if(stop<=start || (start>midnight&&!day.equals(today))){
      readDay(call,rc,gen,user,zone,day.plusDays(1),today,binding,end,samples);return;
    }
    try{
      // One bucket longer than the exact interval, including 25h DST days.
      LocalDataReadRequest req=new LocalDataReadRequest.Builder().aggregate(LocalDataType.TYPE_STEP_COUNT_DELTA)
        .bucketByTime(26,TimeUnit.HOURS).setTimeRange(start,stop,TimeUnit.MILLISECONDS).build();
      rc.readData(req).addOnSuccessListener(response->{
        if(!current(gen,user)){fail(call,gen,"Account changed");return;}
        try{
          Integer total=null;boolean conflict=false;
          for(LocalBucket bucket:response.getBuckets())for(LocalDataSet set:bucket.getDataSets())for(LocalDataPoint point:set.getDataPoints()){
            int value=point.getValue(LocalField.FIELD_STEPS).asInt();
            if(value<0||point.getStartTime(TimeUnit.MILLISECONDS)<start||point.getEndTime(TimeUnit.MILLISECONDS)>stop){conflict=true;continue;}
            if(total!=null&&total!=value)conflict=true;else total=value;
          }
          if(!conflict&&total!=null){
            JSObject row=new JSObject();row.put("startDate",Instant.ofEpochMilli(midnight).toString());row.put("endDate",Instant.ofEpochMilli(stop).toString());row.put("value",total);samples.put(row);
          }
          readDay(call,rc,gen,user,zone,day.plusDays(1),today,binding,end,samples);
        }catch(Exception e){fail(call,gen,"Recording aggregate invalid");}
      }).addOnFailureListener(e->fail(call,gen,"Recording read failed"));
    }catch(Exception e){fail(call,gen,"Recording read failed");}
  }
}
