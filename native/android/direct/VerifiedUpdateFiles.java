package ru.forma.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;

import org.json.JSONObject;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;

/** Private, bounded and credential-free update staging. Android verifies the install again. */
final class VerifiedUpdateFiles {
  static final Object STATE_LOCK = new Object();
  static final String PREFS="forma_direct_updates_v1";
  static final String ENABLED="enabled";
  static final String STATE="state";
  static final String READY_CODE="ready_code";
  static final String READY_SHA="ready_sha";
  static final String READY_VERSION="ready_version";
  static final String HIGHEST_CODE="highest_code";
  static final String HIGHEST_SHA="highest_sha";
  private static final int BUFFER=64*1024;
  interface Continue { boolean allowed(); }
  static class Update {
    long code; String name, sha;
    Update(long c,String n,String s) {code=c;name=n;sha=s.toLowerCase(Locale.ROOT);}
  }
  static SharedPreferences prefs(Context c){return c.getSharedPreferences(PREFS,Context.MODE_PRIVATE);}
  static File dir(Context c){return new File(c.getFilesDir(),"forma-verified-update");}
  static File ready(Context c){return new File(dir(c),"verified.apk");}
  static File part(Context c){return new File(dir(c),"download.part.apk");}
  static File installDir(Context c){return new File(c.getFilesDir(),"forma-install-ready");}
  static File installCopy(Context c){return new File(installDir(c),"install.apk");}
  static boolean wifi(Context c) {
    try {
      ConnectivityManager cm=(ConnectivityManager)c.getSystemService(Context.CONNECTIVITY_SERVICE);
      if(cm==null||cm.isActiveNetworkMetered())return false;
      NetworkCapabilities caps=cm.getNetworkCapabilities(cm.getActiveNetwork());
      return caps!=null&&caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
    }catch(Exception e){return false;}
  }
  static boolean enabled(Context c){return prefs(c).getBoolean(ENABLED,false);}
  static void state(Context c,String status) {
    synchronized(STATE_LOCK){prefs(c).edit().putString(STATE,status).apply();}
  }
  static void discardReady(Context c) {
    synchronized(STATE_LOCK) {
      ready(c).delete();
      prefs(c).edit().remove(READY_CODE).remove(READY_SHA).remove(READY_VERSION).apply();
    }
  }
  static String hex(byte[] bytes) {
    char[] table="0123456789abcdef".toCharArray(),out=new char[bytes.length*2];
    for(int i=0;i<bytes.length;i++){int b=bytes[i]&255;out[i*2]=table[b>>>4];out[i*2+1]=table[b&15];}return new String(out);
  }
  static String sha(File file)throws Exception{
    if(!file.isFile()||file.length()<=0||file.length()>VerifiedUpdatePolicy.MAX_APK)throw new IOException("size");
    MessageDigest digest=MessageDigest.getInstance("SHA-256");
    try(InputStream in=new BufferedInputStream(new FileInputStream(file))){
      byte[] b=new byte[BUFFER];int n;while((n=in.read(b))!=-1)digest.update(b,0,n);
    }return hex(digest.digest());
  }
  @SuppressWarnings("deprecation") static int signingFlags(){return Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;}
  @SuppressWarnings("deprecation") static String signer(PackageInfo info)throws Exception{
    if(info==null)return null;
    Signature[] signatures=Build.VERSION.SDK_INT>=28?(info.signingInfo==null?null:info.signingInfo.getApkContentsSigners()):info.signatures;
    if(signatures==null||signatures.length!=1||signatures[0]==null)return null;
    return hex(MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray()));
  }
  @SuppressWarnings("deprecation") static long code(PackageInfo info){return info==null?0:Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;}
  static PackageInfo installed(Context c)throws Exception{
    PackageInfo info=c.getPackageManager().getPackageInfo(c.getPackageName(),signingFlags());
    if(!VerifiedUpdatePolicy.identity(info.packageName,signer(info),code(info),info.versionName))throw new IOException("installed-identity");
    return info;
  }
  static boolean eligibleInstalled(Context c){try{installed(c);return true;}catch(Exception e){return false;}}
  static boolean verifyArchive(Context c,File file,Update update)throws Exception{
    PackageInfo current=installed(c);
    // Public signer and hash are separately checked before Android handles installation.
    PackageInfo archive=c.getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(),signingFlags());
    return archive!=null&&VerifiedUpdatePolicy.archive(archive.packageName,signer(archive),code(archive),archive.versionName,
      update.code,update.name,sha(file),update.sha,code(current));
  }
  static Update saved(Context c) {
    SharedPreferences p=prefs(c); long code=p.getLong(READY_CODE,0);String name=p.getString(READY_VERSION,""),sha=p.getString(READY_SHA,"");
    return VerifiedUpdatePolicy.code(code)&&VerifiedUpdatePolicy.name(name)&&VerifiedUpdatePolicy.digest(sha)&&ready(c).isFile()?new Update(code,name,sha):null;
  }
  static boolean monotonic(Context c,Update update) {
    SharedPreferences p=prefs(c);long highest=p.getLong(HIGHEST_CODE,0);String highestSha=p.getString(HIGHEST_SHA,"");
    return update.code>highest||(update.code==highest&&update.sha.equals(highestSha));
  }
  static HttpsURLConnection open(String fixed,Continue keepGoing,String accept)throws Exception{
    URI uri=URI.create(fixed);Set<String> seen=new HashSet<>();
    for(int i=0;i<4;i++){
      if(!keepGoing.allowed()||!seen.add(uri.toString()))throw new InterruptedIOException("cancelled");
      HttpsURLConnection connection=(HttpsURLConnection)uri.toURL().openConnection();
      connection.setInstanceFollowRedirects(false);
      connection.setConnectTimeout(15000); connection.setReadTimeout(20000);
      connection.setUseCaches(false); connection.setRequestProperty("Accept",accept);
      connection.setRequestProperty("Cache-Control","no-cache");
      connection.setRequestProperty("Cookie","");
      int status;
      try{ status=connection.getResponseCode(); }catch(Exception e){connection.disconnect();throw e;}
      if(status==200)return connection;
      String location=connection.getHeaderField("Location");connection.disconnect();
      if(status!=301&&status!=302&&status!=303&&status!=307&&status!=308)throw new IOException("http");
      URI next=VerifiedUpdatePolicy.redirect(uri,location);if(next==null)throw new IOException("redirect");
      uri=next;
    }
    throw new IOException("redirect-limit");
  }
  static Update fetchManifest(Continue keepGoing)throws Exception{
    HttpsURLConnection conn=open(VerifiedUpdatePolicy.MANIFEST,keepGoing,"application/json");
    try(InputStream stream=conn.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()) {
      if(conn.getContentLengthLong()>16384)throw new IOException("manifest-size");
      byte[] b=new byte[4096];int n;
      while((n=stream.read(b))!=-1) {if(!keepGoing.allowed()||out.size()+n>16384)throw new IOException("manifest-size");out.write(b,0,n);}
      JSONObject m=new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
      Object rawCode=m.opt("versionCode");
      if(!(rawCode instanceof Number)||((Number)rawCode).doubleValue()!=((Number)rawCode).longValue())throw new IOException("manifest-code");
      long code=((Number)rawCode).longValue();
      // Earlier ordinary release manifests intentionally don't enable installation
      // from direct builds. No permission-bearing APK until explicit direct publication.
      if(!"direct".equals(m.optString("distribution","")))return null;
      String pkg=m.optString("packageId",""),signer=m.optString("signerSha256",""),url=m.optString("apkUrl","");
      String sha=m.optString("apkSha256",""),name=m.optString("versionName","");
      if(!VerifiedUpdatePolicy.manifest("direct",pkg,signer,url,sha,code,name))throw new IOException("manifest-invalid");
      return new Update(code,name,sha);
    }finally{conn.disconnect();}
  }
  static void download(Context c,Update update,Continue allowed)throws Exception{
    File folder=dir(c);if(!folder.exists()&&!folder.mkdirs())throw new IOException("storage");
    File temporary=part(c); temporary.delete();
    HttpsURLConnection conn=open(VerifiedUpdatePolicy.APK,allowed,"application/octet-stream");
    try(InputStream in=new BufferedInputStream(conn.getInputStream());FileOutputStream raw=new FileOutputStream(temporary);BufferedOutputStream out=new BufferedOutputStream(raw)) {
      if(conn.getContentLengthLong()>VerifiedUpdatePolicy.MAX_APK)throw new IOException("size");
      byte[] buffer=new byte[BUFFER];long bytes=0;int n;
      // Bounded total time in addition to connection/read timeouts.
      long deadline=android.os.SystemClock.elapsedRealtime()+8L*60*1000;
      while((n=in.read(buffer))!=-1) {
        bytes+=n;if(bytes>VerifiedUpdatePolicy.MAX_APK||!allowed.allowed()||android.os.SystemClock.elapsedRealtime()>deadline)throw new IOException("cancelled");
        out.write(buffer,0,n);
      }
      out.flush();raw.getFD().sync();
    }finally{conn.disconnect();}
    if(!allowed.allowed()||!verifyArchive(c,temporary,update))throw new IOException("verify");
    synchronized(STATE_LOCK) {
      if(!allowed.allowed()||!monotonic(c,update))throw new IOException("cancelled");
      // Same private directory: rename preserves a single fully verified APK.
      if(!temporary.renameTo(ready(c)))throw new IOException("rename");
      prefs(c).edit().putLong(READY_CODE,update.code).putString(READY_SHA,update.sha).putString(READY_VERSION,update.name)
        .putLong(HIGHEST_CODE,update.code).putString(HIGHEST_SHA,update.sha).putString(STATE,"ready").commit();
    }
  }
  static File handoffCopy(Context c,Update update)throws Exception {
    File folder=installDir(c);if(!folder.exists()&&!folder.mkdirs())throw new IOException("storage");
    File pending=new File(folder,"install.part.apk"); pending.delete();
    try {
      // The worker may stage a later release concurrently. An atomic replace of
      // the staging file does not change this already-open file descriptor.
      try(InputStream in=new BufferedInputStream(new FileInputStream(ready(c)));FileOutputStream raw=new FileOutputStream(pending);BufferedOutputStream out=new BufferedOutputStream(raw)) {
        byte[] b=new byte[BUFFER];int n;long bytes=0;
        while((n=in.read(b))!=-1) {bytes+=n;if(bytes>VerifiedUpdatePolicy.MAX_APK||!enabled(c))throw new IOException("cancelled");out.write(b,0,n);}
        out.flush();raw.getFD().sync();
      }
      if(!verifyArchive(c,pending,update)||!enabled(c)||!pending.renameTo(installCopy(c)))throw new IOException("copy");
      return installCopy(c);
    }finally{pending.delete();}
  }
  private VerifiedUpdateFiles(){}
}
