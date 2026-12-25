package ru.forma.app;

import android.content.Intent;
import android.content.Context;
import android.net.Uri;
import android.provider.Settings;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.FileProvider;
import androidx.work.*;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.TimeUnit;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import android.content.ComponentName;
import android.content.pm.ResolveInfo;

/** Direct distribution only. Background downloader, foreground user-confirmed system installer. */
@CapacitorPlugin(name="AppAutoUpdate")
public final class AppAutoUpdatePlugin extends Plugin {
  static final String PERIODIC="forma-direct-update-periodic-v1",NOW="forma-direct-update-now-v1";
  private static final AtomicBoolean INSTALLING=new AtomicBoolean(false);
  private static final AtomicLong INSTALL_GENERATION=new AtomicLong();
  private final ExecutorService executor=Executors.newSingleThreadExecutor();
  private static Constraints wifi(){return new Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build();}
  private static void schedule(Context c,boolean now){
    WorkManager work=WorkManager.getInstance(c);
    PeriodicWorkRequest periodic=new PeriodicWorkRequest.Builder(AppUpdateDownloadWorker.class,6,TimeUnit.HOURS)
      .setConstraints(wifi()).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,15,TimeUnit.MINUTES).build();
    work.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,periodic);
    if(now)work.enqueueUniqueWork(NOW,ExistingWorkPolicy.KEEP,new OneTimeWorkRequest.Builder(AppUpdateDownloadWorker.class)
      .setConstraints(wifi()).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,15,TimeUnit.MINUTES).build());
  }
  @Override public void load(){
    Context c=getContext();
    if(VerifiedUpdateFiles.enabled(c)&&VerifiedUpdateFiles.eligibleInstalled(c))schedule(c,false);
  }
  private JSObject state(){
    Context c=getContext(); JSObject out=new JSObject();
    boolean eligible=VerifiedUpdateFiles.eligibleInstalled(c),enabled=VerifiedUpdateFiles.enabled(c);
    VerifiedUpdateFiles.Update saved=VerifiedUpdateFiles.saved(c);
    try{if(saved!=null&&saved.code<=VerifiedUpdateFiles.code(VerifiedUpdateFiles.installed(c))){VerifiedUpdateFiles.discardReady(c);VerifiedUpdateFiles.installCopy(c).delete();saved=null;}}catch(Exception ignored){saved=null;}
    out.put("supported",eligible);out.put("enabled",enabled);out.put("wifi",VerifiedUpdateFiles.wifi(c));
    out.put("canInstall",c.getPackageManager().canRequestPackageInstalls());
    out.put("phase",enabled?VerifiedUpdateFiles.prefs(c).getString(VerifiedUpdateFiles.STATE,"idle"):"disabled");
    out.put("ready",eligible&&enabled&&saved!=null&&"ready".equals(VerifiedUpdateFiles.prefs(c).getString(VerifiedUpdateFiles.STATE,"idle")));
    if(saved!=null){out.put("versionCode",saved.code);out.put("versionName",saved.name);}
    return out;
  }
  @PluginMethod public void getState(PluginCall call){call.resolve(state());}
  @PluginMethod public void setEnabled(PluginCall call){
    boolean enabled=Boolean.TRUE.equals(call.getBoolean("enabled",false));Context c=getContext();
    if(enabled&&!VerifiedUpdateFiles.eligibleInstalled(c)){call.reject("Подпись установки отличается.","identity");return;}
    synchronized(VerifiedUpdateFiles.STATE_LOCK){
      VerifiedUpdateFiles.prefs(c).edit().putBoolean(VerifiedUpdateFiles.ENABLED,enabled).putString(VerifiedUpdateFiles.STATE,enabled?"idle":"disabled").commit();
      if(!enabled){
        WorkManager.getInstance(c).cancelUniqueWork(PERIODIC);WorkManager.getInstance(c).cancelUniqueWork(NOW);
        VerifiedUpdateFiles.discardReady(c);VerifiedUpdateFiles.installCopy(c).delete();
      }else schedule(c,true);
    }
    call.resolve(state());
  }
  @PluginMethod public void checkNow(PluginCall call){
    if(VerifiedUpdateFiles.enabled(getContext()))schedule(getContext(),true);
    call.resolve(state());
  }
  @PluginMethod public void openInstallPermission(PluginCall call){
    if(!VerifiedUpdateFiles.enabled(getContext())||!VerifiedUpdateFiles.eligibleInstalled(getContext())){call.reject("Обновления отключены.","disabled");return;}
    getActivity().runOnUiThread(()->{
      try{getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getContext().getPackageName())));call.resolve();}
      catch(Exception e){call.reject("Открой разрешение установки приложений в настройках Android.","permission");}
    });
  }
  private boolean nativeSafe(Context c){
    // Native GPS uses a persistent recorder that can still run when WebView is idle.
    // Completed GPS results are persisted and will be synchronized after update.\n    return !FlaneuringStore.status(c).optBoolean("active",true);
  }
  @PluginMethod public void cancelInstall(PluginCall call){INSTALL_GENERATION.incrementAndGet();call.resolve();}
  @PluginMethod public void installVerified(PluginCall call){
    final Context c=getContext();Integer expected=call.getInt("versionCode");
    if(!Boolean.TRUE.equals(call.getBoolean("safeToInstall",false))||expected==null){
      call.reject("Открой экран обновлений и попробуй снова.","update-state");return;
    }
    if(!nativeSafe(c)){
      call.reject("Сейчас идёт запись GPS-маршрута. Заверши запись перед обновлением.","workout");return;
    }
    if(!VerifiedUpdateFiles.enabled(c)||!c.getPackageManager().canRequestPackageInstalls()){
      call.reject("Разреши установку приложений в настройках Android.","permission");return;
    }
    if(!INSTALLING.compareAndSet(false,true)){call.reject("Проверка уже выполняется.","busy");return;}
    final long generation=INSTALL_GENERATION.incrementAndGet();
    executor.execute(()->{
      try{
        // Reconfirm the current owner-approved URL and digest before handing to
        // the package installer; revocation/change after background download fails closed.
        VerifiedUpdateFiles.Update current=VerifiedUpdateFiles.fetchManifest(()->VerifiedUpdateFiles.enabled(c)&&INSTALL_GENERATION.get()==generation);
        VerifiedUpdateFiles.Update saved=VerifiedUpdateFiles.saved(c);
        if(current==null||saved==null||expected!=saved.code||current.code!=saved.code||!current.sha.equals(saved.sha)||
           !current.name.equals(saved.name)||!VerifiedUpdateFiles.verifyArchive(c,VerifiedUpdateFiles.ready(c),current)||
           !VerifiedUpdateFiles.monotonic(c,current))throw new IllegalStateException("invalid-update");
        final java.io.File handoff=VerifiedUpdateFiles.handoffCopy(c,current);
        getActivity().runOnUiThread(()->{
          try{
            if(INSTALL_GENERATION.get()!=generation||!getActivity().hasWindowFocus()||getActivity().isFinishing()||!nativeSafe(c)||!VerifiedUpdateFiles.enabled(c)||
               !c.getPackageManager().canRequestPackageInstalls())throw new IllegalStateException("unsafe");
            Uri uri=FileProvider.getUriForFile(c,c.getPackageName()+".updatefiles",handoff);
            // Android owns the confirmation UI; no accessibility, silent
            // install, root privileges, or private package-installer APIs.
            Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            install.setClipData(android.content.ClipData.newRawUri("FORMA update",uri));
            // Limit the handoff to Android's system APK installer, never a
            // third-party file opener advertising the APK MIME type.
            ResolveInfo target=c.getPackageManager().resolveActivity(install,PackageManager.MATCH_DEFAULT_ONLY|PackageManager.MATCH_SYSTEM_ONLY);
            if(target==null||target.activityInfo==null||"android".equals(target.activityInfo.packageName))throw new IllegalStateException("installer missing");
            install.setComponent(new ComponentName(target.activityInfo.packageName,target.activityInfo.name));
            getActivity().startActivity(install);call.resolve();
          }catch(Exception e){call.reject("Установка пока невозможна. Вернись на экран обновлений и попробуй ещё раз.","installer");}
          finally{INSTALLING.set(false);}
        });
      }catch(Exception e){INSTALLING.set(false);call.reject("Не удалось подтвердить скачанное обновление. Проверь интернет и актуальную версию.","verify");}
    });
  }
}
