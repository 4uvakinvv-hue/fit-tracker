package ru.forma.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Build;

import androidx.core.content.ContextCompat;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class StepCounterWorker extends Worker {
  public StepCounterWorker(@NonNull Context context,@NonNull WorkerParameters params){super(context,params);}

  @NonNull
  @Override
  public Result doWork(){
    Context context=getApplicationContext();
    if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.Q &&
      ContextCompat.checkSelfPermission(context,Manifest.permission.ACTIVITY_RECOGNITION)!=PackageManager.PERMISSION_GRANTED){
      return Result.success();
    }
    StepCounterStore.Binding binding=StepCounterStore.activeBinding(context);
    if(binding==null)return Result.success();
    SensorManager manager=(SensorManager)context.getSystemService(Context.SENSOR_SERVICE);
    if(manager==null)return Result.success();
    Sensor sensor=manager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
    if(sensor==null)return Result.success();

    HandlerThread thread=new HandlerThread("FormaStepCounterWorker");
    thread.start();
    CountDownLatch latch=new CountDownLatch(1);
    AtomicBoolean failed=new AtomicBoolean(false);
    SensorEventListener listener=new SensorEventListener(){
      @Override public void onSensorChanged(SensorEvent event){
        if(event.sensor.getType()!=Sensor.TYPE_STEP_COUNTER)return;
        try{
          if(Float.isFinite(event.values[0])&&event.values[0]>=0f){
            // Preserve event timestamp, and commit inside this callback before
            // another listener can re-order a raw reading.
            StepCounterStore.update(context,binding,Math.round((double)event.values[0]),event.timestamp);
          }
        }catch(RuntimeException e){failed.set(true);}
        finally{latch.countDown();}
      }
      @Override public void onAccuracyChanged(Sensor sensor,int accuracy){}
    };

    try{
      if(manager.registerListener(listener,sensor,SensorManager.SENSOR_DELAY_NORMAL,new Handler(thread.getLooper()))){
        latch.await(10,TimeUnit.SECONDS);
      }
    }catch(InterruptedException e){
      Thread.currentThread().interrupt();
      return Result.retry();
    }finally{
      manager.unregisterListener(listener);
      thread.quitSafely();
    }
    return failed.get()?Result.retry():Result.success();
  }
}
