package ru.forma.recompot;
import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.*;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.time.LocalDate;
import java.time.ZoneId;

final class LiveClient {
  private static final String BASE="https://osxxmmutwehabkvylkki.supabase.co";
  private static final String PUBLIC="sb_publishable_gz-nZ6AqOiz8dXF3TVkXoQ_TBceFTXW";
  private static final String ALIAS="forma100_session_v1";
  static final Object LOCK = new Object();
  private final Context ctx;
  LiveClient(Context context){ctx=context.getApplicationContext();}
  private SecretKey key() throws Exception {
    KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
    if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
    KeyGenerator kg=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
    kg.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());return kg.generateKey();
  }
  private void store(String refresh) throws Exception {
    Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());
    String v=Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(c.doFinal(refresh.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
    if(!ctx.getSharedPreferences("live_auth",Context.MODE_PRIVATE).edit().putString("refresh",v).commit())throw new IOException();
  }
  private String token() throws Exception {
    String v=ctx.getSharedPreferences("live_auth",Context.MODE_PRIVATE).getString("refresh",null);if(v==null)return null;
    String[] p=v.split(":",2);Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(p[0],Base64.NO_WRAP)));return new String(c.doFinal(Base64.decode(p[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
  }
  void logout(){ctx.getSharedPreferences("live_auth",Context.MODE_PRIVATE).edit().clear().commit();}
  private Object req(String path,String access,JSONObject body) throws Exception {
    HttpURLConnection c=(HttpURLConnection)new URL(BASE+path).openConnection();
    c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(25000);c.setRequestProperty("apikey",PUBLIC);c.setRequestProperty("Accept","application/json");
    if(access!=null)c.setRequestProperty("Authorization","Bearer "+access);
    try {if(body!=null){c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}}
      int status=c.getResponseCode();if(status<200||status>=300)throw new HttpError(status);
      if(status==204)return JSONObject.NULL;
      try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1){out.write(buf,0,n);if(out.size()>4000000)throw new IOException();}return new JSONTokener(out.toString("UTF-8")).nextValue();}
    }finally{c.disconnect();}
  }
  JSONObject login(String email,String password) throws Exception {JSONObject auth=(JSONObject)req("/auth/v1/token?grant_type=password",null,new JSONObject().put("email",email).put("password",password));return read(auth,100);}
  private JSONObject refreshAuth() throws Exception {
    String refresh=token();
    if(refresh==null)return null;
    try {
      return (JSONObject)req("/auth/v1/token?grant_type=refresh_token",null,new JSONObject().put("refresh_token",refresh));
    } catch(HttpError error) {
      if(error.status!=400&&error.status!=401)throw error;
      logout();
      return null;
    }
  }
  JSONObject refresh() throws Exception {return refresh(true);}
  JSONObject refresh(boolean fullHistory) throws Exception {
    JSONObject auth=refreshAuth();
    return auth==null?new JSONObject().put("connected",false):read(auth,fullHistory?100:1);
  }
  JSONObject writeProgram(JSONObject body) throws Exception {
    JSONObject auth=refreshAuth();
    if(auth==null)throw new HttpError(401);
    store(auth.getString("refresh_token"));
    String access=auth.getString("access_token");
    req("/rest/v1/rpc/forma100_write",access,body);
    JSONObject result=new JSONObject();
    try { result.put("program",readProgram(access)); } catch(Exception ignored) {}
    return result;
  }
  JSONObject readMeals(String date) throws Exception {
    JSONObject auth=refreshAuth();
    if(auth==null)throw new HttpError(401);
    store(auth.getString("refresh_token"));
    return (JSONObject)req("/functions/v1/forma100-diary",auth.getString("access_token"),new JSONObject().put("date",date));
  }
  private Object readProgram(String access) throws Exception {
    return req("/rest/v1/rpc/forma100_state",access,new JSONObject());
  }
  private JSONObject read(JSONObject auth,int limit) throws Exception {
    String access=auth.getString("access_token");store(auth.getString("refresh_token"));String uid=auth.getJSONObject("user").getString("id");
    if(!uid.matches("[0-9a-fA-F-]{36}"))throw new IOException();
    String today=LocalDate.now(ZoneId.of("Europe/Moscow")).toString(),from=LocalDate.parse(today).minusDays(13).toString();
    JSONObject result=new JSONObject().put("connected",true).put("userId",uid);
    try {
      JSONArray profile=(JSONArray)req("/rest/v1/profiles?select=name&id=eq."+uid,access,null);
      if(profile.length()>0)result.put("name",profile.getJSONObject(0).optString("name"));
    } catch(Exception ignored) {}
    try {
      JSONArray rows=(JSONArray)req("/rest/v1/forma100_baselines?select=measured_on,weight_kg,source&user_id=eq."+uid,access,null);
      if(rows.length()==1)result.put("baseline",rows.getJSONObject(0));
    } catch(Exception e) { result.put("baselineUnavailable",true); }
    try { result.put("steps",req("/rest/v1/daily_steps?select=date,steps,updated_at&user_id=eq."+uid+"&date=gte."+from+"&date=lte."+today,access,null)); }
    catch(Exception ignored) {}
    try { result.put("sessions",req("/rest/v1/sessions?select=date,type,confirmed&user_id=eq."+uid+"&confirmed=eq.true&date=gte."+from+"&date=lte."+today,access,null)); }
    catch(Exception ignored) {}
    try {JSONObject fs=(JSONObject)req("/functions/v1/fatsecret",access,new JSONObject().put("action","status"));JSONObject snap=fs.optJSONObject("snapshot");result.put("lastSyncedAt",fs.opt("lastSyncedAt"));result.put("days",snap==null?new JSONArray():snap.optJSONArray("days"));result.put("fatsecretConnected",fs.optBoolean("connected"));}catch(Exception e){result.put("days",new JSONArray()).put("fatsecretConnected",false);}
    try {result.put("reports",req("/rest/v1/forma100_daily_reports?select=report_day,program_day,participants,curator_text,curator_source,input_status,generated_at,ai_at&user_id=eq."+uid+"&report_day=lt."+today+"&order=report_day.desc&limit="+limit,access,null));}
    catch(Exception e){result.put("reportsUnavailable",true);}
    try { result.put("program",readProgram(access)); } catch(Exception e) { result.put("programUnavailable",true); }
    return result;
  }
  static final class HttpError extends IOException {final int status;HttpError(int s){status=s;}}
}
