package ru.forma.recompot;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** Android schedules this independently of the Activity; no always-on foreground process. */
public final class RefreshJob extends JobService {
    private static final int ID=10007;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private Future<?> running;
    static void ensure(Context c) {
        if(AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c,BoardWidget.class)).length==0)return;
        JobScheduler js=c.getSystemService(JobScheduler.class);
        if(js.getPendingJob(ID)==null)js.schedule(new JobInfo.Builder(ID,new ComponentName(c,RefreshJob.class))
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(30*60*1000L).setPersisted(true).build());
    }
    static void cancel(Context c){c.getSystemService(JobScheduler.class).cancel(ID);}
    @Override public boolean onStartJob(JobParameters params){
        running=io.submit(()->{
          boolean retry=false;
          try {synchronized(LiveClient.LOCK){
            String raw=getSharedPreferences("widget_cache",MODE_PRIVATE).getString("payload","{}");
            JSONObject previous=new JSONObject(raw);
            if(previous.optString("accountId","").isEmpty()) { /* manual mode or not signed in */ }
            else {
              JSONObject data=new LiveClient(this).refresh(false);
              if(Thread.currentThread().isInterrupted())return;
              // Re-read local configuration; a user may have changed it while the network was busy.
              JSONObject latest=new JSONObject(getSharedPreferences("widget_cache",MODE_PRIVATE).getString("payload","{}"));
              if(!data.optBoolean("connected")) BoardWidget.store(this,"{}");
              else if(data.optString("userId").equals(latest.optString("accountId"))&&data.optJSONObject("baseline")!=null&&latest.optJSONObject("config")!=null) {
                JSONObject updated=WidgetModel.update(latest,data);
                BoardWidget.store(this,updated.toString());
              }
            }
          }}catch(Exception e){retry=true;}
          if(!Thread.currentThread().isInterrupted())jobFinished(params,retry);
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters params){if(running!=null)running.cancel(true);return true;}
    @Override public void onDestroy(){io.shutdownNow();super.onDestroy();}
}
