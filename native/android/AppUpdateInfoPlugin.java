package ru.forma.app;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.MessageDigest;

/** Read metadata of this installed application only. No device identifier. */
@CapacitorPlugin(name="AppUpdateInfo")
public final class AppUpdateInfoPlugin extends Plugin {
  private static String sha256(Signature signer) throws Exception {
    byte[] digest=MessageDigest.getInstance("SHA-256").digest(signer.toByteArray());
    char[] hex="0123456789abcdef".toCharArray();
    char[] output=new char[digest.length*2];
    for(int i=0;i<digest.length;i++){
      int value=digest[i]&0xff;
      output[i*2]=hex[value>>>4];
      output[i*2+1]=hex[value&0xf];
    }
    return new String(output);
  }

  @PluginMethod
  @SuppressWarnings("deprecation") // API 26/27 use the legacy own-package flag
  public void getInstalledInfo(PluginCall call){
    try{
      Context context=getContext();
      String packageId=context.getPackageName();
      PackageManager manager=context.getPackageManager();
      boolean modern=Build.VERSION.SDK_INT>=Build.VERSION_CODES.P;
      PackageInfo info=manager.getPackageInfo(packageId,
        modern?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES);
      // Use current APK signers, not certificate history: same-signer updates
      // are supported; unverified rotation or multi-signer migration is not.
      Signature[] signers=modern?(info.signingInfo==null?null:info.signingInfo.getApkContentsSigners()):info.signatures;
      if(signers==null||signers.length!=1||signers[0]==null){
        call.reject("Installed signing identity cannot be verified","unknown_signer");
        return;
      }
      long code=modern?info.getLongVersionCode():info.versionCode;
      if(code<=0||info.versionName==null){
        call.reject("Installed version cannot be verified","unknown_version");
        return;
      }
      JSObject out=new JSObject();
      out.put("packageId",packageId);
      out.put("versionCode",code);
      out.put("versionName",info.versionName);
      out.put("signerSha256",sha256(signers[0]));
      call.resolve(out);
    }catch(Exception e){
      // Do not leak device or exception details into an app notification.
      call.reject("Installed application metadata is unavailable","unavailable");
    }
  }
}
