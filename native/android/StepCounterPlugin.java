package ru.forma.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;

import androidx.core.content.ContextCompat;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(
  name="StepCounter",
  permissions={
    @Permission(alias="activity",strings={Manifest.permission.ACTIVITY_RECOGNITION})
  }
)
public class StepCounterPlugin extends Plugin implements SensorEventListener {
  private SensorManager sensorManager;
  private Sensor sensor;
  private HandlerThread thread;
  private Handler handler;
  // All fields below are accessed on the sensor handler, not concurrently by
  // main Activity, bridge thread and sensor callbacks.
  private PluginCall pendingCall;
  private StepCounterStore.Binding binding;
  private boolean listening;
  private boolean receivedEvent;
  private boolean foreground=true;

  @Override
  public void load(){
    sensorManager=(SensorManager)getContext().getSystemService(Context.SENSOR_SERVICE);
    sensor=sensorManager!=null?sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER):null;
    thread=new HandlerThread("FormaStepCounter");
    thread.start();
    handler=new Handler(thread.getLooper());
    PeriodicWorkRequest request=new PeriodicWorkRequest.Builder(StepCounterWorker.class,15,TimeUnit.MINUTES).build();
    WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork(
      "forma-native-step-counter",
      ExistingPeriodicWorkPolicy.UPDATE,
      request
    );
  }

  private boolean permissionGranted(){
    return Build.VERSION.SDK_INT<Build.VERSION_CODES.Q ||
      ContextCompat.checkSelfPermission(getContext(),Manifest.permission.ACTIVITY_RECOGNITION)==PackageManager.PERMISSION_GRANTED;
  }

  @PluginMethod
  public void requestPermission(PluginCall call){
    if(permissionGranted()){
      JSObject out=new JSObject();out.put("granted",true);call.resolve(out);return;
    }
    requestPermissionForAlias("activity",call,"activityPermissionCallback");
  }

  @PermissionCallback
  private void activityPermissionCallback(PluginCall call){
    JSObject out=new JSObject();out.put("granted",permissionGranted());call.resolve(out);
  }

  private void stopListening(){
    if(listening&&sensorManager!=null)sensorManager.unregisterListener(this);
    listening=false;receivedEvent=false;
  }

  private boolean startListening(){
    if(listening)return true;
    if(!foreground||binding==null||!permissionGranted()||sensorManager==null||sensor==null)return false;
    listening=sensorManager.registerListener(this,sensor,SensorManager.SENSOR_DELAY_NORMAL,handler);
    return listening;
  }

  private void finishPending(boolean cached){
    PluginCall call=pendingCall;
    pendingCall=null;
    if(call==null)return;
    try{
      StepCounterStore.Snapshot snapshot=StepCounterStore.read(getContext(),binding);
      if(snapshot==null){call.reject("Step counter account changed","account_changed");return;}
      JSArray rows=new JSArray();
      for(Map.Entry<LocalDate,Integer> row:snapshot.rows.entrySet()){
        JSObject item=new JSObject();
        item.put("date",row.getKey().toString());
        item.put("steps",row.getValue().intValue());
        rows.put(item);
      }
      JSObject out=new JSObject();
      out.put("date",snapshot.date);
      out.put("counter",snapshot.counter);
      out.put("todaySteps",snapshot.todaySteps==null?JSONObject.NULL:snapshot.todaySteps);
      out.put("rows",rows);
      out.put("source",cached?"android_step_counter_cached":"android_step_counter");
      call.resolve(out);
    }catch(RuntimeException e){call.reject("Could not read step counter","storage_error",e);}
  }

  @PluginMethod
  public void readTodaySteps(PluginCall call){
    if(!permissionGranted()){call.reject("ACTIVITY_RECOGNITION permission required","permission_required");return;}
    if(sensorManager==null||sensor==null){call.reject("Step counter sensor unavailable","unavailable");return;}
    final String user;
    try{user=UUID.fromString(call.getString("userId","")).toString();}
    catch(RuntimeException e){call.reject("Step counter requires active account","account_required");return;}
    handler.post(()->{
      if(pendingCall!=null){call.reject("Step counter read already in progress","busy");return;}
      try{
        StepCounterStore.Binding next=StepCounterStore.bind(getContext(),user);
        if(binding==null||!binding.generation.equals(next.generation)){
          stopListening();
          binding=next;
        }
        pendingCall=call;
        if(!startListening()||receivedEvent){
          finishPending(true);
          return;
        }
        // A missing event is unknown, not zero. Return only stored observations.
        handler.postDelayed(()->{if(pendingCall==call)finishPending(true);},3500);
      }catch(RuntimeException e){
        pendingCall=null;call.reject("Could not bind step counter","storage_error",e);
      }
    });
  }

  @PluginMethod
  public void clearActiveUser(PluginCall call){
    final String user;
    try{user=UUID.fromString(call.getString("userId","")).toString();}
    catch(RuntimeException e){call.reject("Step counter requires active account","account_required");return;}
    handler.post(()->{
      try{
        StepCounterStore.clearActiveUser(getContext(),user);
        if(binding!=null&&binding.user.equals(user)){
          stopListening();
          binding=null;
          PluginCall read=pendingCall;
          pendingCall=null;
          if(read!=null)read.reject("Step counter account changed","account_changed");
        }
        call.resolve();
      }catch(RuntimeException e){call.reject("Could not clear step counter account","storage_error",e);}
    });
  }

  @Override
  public void onSensorChanged(SensorEvent event){
    if(event.sensor.getType()!=Sensor.TYPE_STEP_COUNTER||binding==null||!listening)return;
    if(!Float.isFinite(event.values[0])||event.values[0]<0f)return;
    try{
      StepCounterStore.Snapshot snapshot=StepCounterStore.update(getContext(),binding,Math.round((double)event.values[0]),event.timestamp);
      if(snapshot==null){
        stopListening();binding=null;
        if(pendingCall!=null){pendingCall.reject("Step counter account changed","account_changed");pendingCall=null;}
        return;
      }
      receivedEvent=true;
      finishPending(false);
    }catch(RuntimeException e){
      if(pendingCall!=null){pendingCall.reject("Could not persist step counter","storage_error",e);pendingCall=null;}
    }
  }

  @Override public void onAccuracyChanged(Sensor sensor,int accuracy){}

  @Override protected void handleOnResume(){
    if(handler!=null)handler.post(()->{
      foreground=true;
      StepCounterStore.Binding next=StepCounterStore.activeBinding(getContext());
      if(next==null||binding==null||!next.generation.equals(binding.generation))stopListening();
      binding=next;
      startListening();
    });
  }

  @Override protected void handleOnPause(){
    if(handler!=null)handler.post(()->{
      foreground=false;
      stopListening();
      finishPending(true);
    });
  }

  @Override protected void handleOnDestroy(){
    if(handler!=null)handler.post(()->{
      stopListening();
      if(pendingCall!=null){pendingCall.reject("Step counter destroyed","unavailable");pendingCall=null;}
      thread.quitSafely();
    });
  }
}
