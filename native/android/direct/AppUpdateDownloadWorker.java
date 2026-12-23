package ru.forma.app;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.atomic.AtomicBoolean;

/** Persistent opt-in job. It never installs an APK or starts UI. */
public final class AppUpdateDownloadWorker extends Worker {
  static final AtomicBoolean RUNNING=new AtomicBoolean(false);
  public AppUpdateDownloadWorker(@NonNull Context context,@NonNull WorkerParameters parameters){super(context,parameters);}
  @NonNull @Override public Result doWork(){
    Context c=getApplicationContext();
    if(!VerifiedUpdateFiles.enabled(c)||!VerifiedUpdateFiles.eligibleInstalled(c))return Result.success();
    if(!VerifiedUpdateFiles.wifi(c))return Result.retry();
    if(!RUNNING.compareAndSet(false,true))return Result.success();
    VerifiedUpdateFiles.Continue allowed=()->!isStopped()&&VerifiedUpdateFiles.enabled(c)&&VerifiedUpdateFiles.wifi(c);
    try {
      VerifiedUpdateFiles.state(c,"checking");
      VerifiedUpdateFiles.Update next=VerifiedUpdateFiles.fetchManifest(allowed);
      if(!allowed.allowed())return Result.success();
      long installed=VerifiedUpdateFiles.code(VerifiedUpdateFiles.installed(c));
      if(next==null||next.code<=installed){
        VerifiedUpdateFiles.discardReady(c);VerifiedUpdateFiles.state(c,next==null?"not-direct":"current");return Result.success();
      }
      if(!VerifiedUpdateFiles.monotonic(c,next))throw new IllegalStateException("rollback");
      VerifiedUpdateFiles.Update existing=VerifiedUpdateFiles.saved(c);
      if(existing!=null&&existing.code==next.code&&existing.sha.equals(next.sha)&&VerifiedUpdateFiles.verifyArchive(c,VerifiedUpdateFiles.ready(c),next)){
        VerifiedUpdateFiles.state(c,"ready");return Result.success();
      }
      VerifiedUpdateFiles.state(c,"downloading");
      VerifiedUpdateFiles.download(c,next,allowed);
      return Result.success();
    }catch(Exception e){
      if(VerifiedUpdateFiles.enabled(c))VerifiedUpdateFiles.state(c,"retry");
      return allowed.allowed()&&getRunAttemptCount()<3?Result.retry():Result.success();
    }finally{
      VerifiedUpdateFiles.part(c).delete();RUNNING.set(false);
    }
  }
}
