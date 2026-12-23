package ru.forma.app;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/** Pure checks shared by downloader and installer. Never accepts an arbitrary APK URL. */
final class VerifiedUpdatePolicy {
  static final String PACKAGE_ID = "ru.forma.app";
  static final String SIGNER = "4367c4c345e8bd7f9a88cc902d6b48032e8608a1f43805733e9578deefa8d5bc";
  static final String BASE = "https://github.com/4uvakinvv-hue/fit-tracker/releases/download/android-signed-current/";
  static final String MANIFEST = BASE + "forma-update.json";
  static final String APK = BASE + "forma-android.apk";
  static final long MAX_VERSION = 2100000000L;
  static final long MAX_APK = 180L * 1024 * 1024;
  private static final Pattern SHA = Pattern.compile("[a-fA-F0-9]{64}");
  static boolean digest(String s) { return s != null && SHA.matcher(s).matches(); }
  static boolean pin(String s) { return digest(s) && SIGNER.equalsIgnoreCase(s); }
  static boolean code(long c) { return c > 0 && c <= MAX_VERSION; }
  static boolean name(String s) { return s != null && s.length()<=32 && s.matches("[0-9]+\\.[0-9]+"); }
  static boolean identity(String pkg,String signer,long code,String versionName) {
    return PACKAGE_ID.equals(pkg) && pin(signer) && code(code) && name(versionName);
  }
  static boolean manifest(String distribution,String pkg,String signer,String url,String sha,long code,String name) {
    return "direct".equals(distribution) && APK.equals(url) && digest(sha) && identity(pkg,signer,code,name);
  }
  static boolean archive(String pkg,String signer,long code,String name,long expectedCode,String expectedName,String actualDigest,String expectedDigest,long installedCode) {
    return identity(pkg,signer,code,name) && code(installedCode) && code>installedCode && code==expectedCode &&
      name.equals(expectedName) && digest(actualDigest) && digest(expectedDigest) && actualDigest.equalsIgnoreCase(expectedDigest);
  }
  static URI redirect(URI current,String location) {
    try {
      URI next=current.resolve(location); String host=next.getHost();
      if(!"https".equals(next.getScheme())||next.getUserInfo()!=null||next.getPort()!=-1||next.getFragment()!=null||host==null) return null;
      host=host.toLowerCase(Locale.ROOT);
      return ("release-assets.githubusercontent.com".equals(host)||"objects.githubusercontent.com".equals(host))?next:null;
    } catch(Exception e) {return null;}
  }
  private VerifiedUpdatePolicy(){}
}
