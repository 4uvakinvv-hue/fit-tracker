package ru.forma.app;
import java.net.URI;
public final class VerifiedUpdatePolicyTest {
  private static void must(boolean condition){if(!condition)throw new AssertionError();}
  public static void main(String[] args) {
    final String pkg=VerifiedUpdatePolicy.PACKAGE_ID, signer=VerifiedUpdatePolicy.SIGNER, url=VerifiedUpdatePolicy.APK,sha="a".repeat(64),wrong="b".repeat(64);
    must(VerifiedUpdatePolicy.manifest("direct",pkg,signer,url,sha,3401,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("store",pkg,signer,url,sha,3401,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("",pkg,signer,url,sha,3401,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("direct","other.app",signer,url,sha,3401,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("direct",pkg,wrong,url,sha,3401,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("direct",pkg,signer,"https://attacker.invalid/apk",sha,3401,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("direct",pkg,signer,url,"bad",3401,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("direct",pkg,signer,url,sha,2100000001L,"3.4"));
    must(!VerifiedUpdatePolicy.manifest("direct",pkg,signer,url,sha,3401,"3.4.1"));
    must(VerifiedUpdatePolicy.archive(pkg,signer,3401,"3.4",3401,"3.4",sha,sha,3301));
    must(!VerifiedUpdatePolicy.archive(pkg,signer,3301,"3.4",3301,"3.4",sha,sha,3301));
    must(!VerifiedUpdatePolicy.archive(pkg,signer,3201,"3.4",3201,"3.4",sha,sha,3301));
    must(!VerifiedUpdatePolicy.archive(pkg,signer,3401,"3.4",3401,"3.4",wrong,sha,3301));
    must(!VerifiedUpdatePolicy.archive(pkg,wrong,3401,"3.4",3401,"3.4",sha,sha,3301));
    must(!VerifiedUpdatePolicy.archive(pkg,signer,3402,"3.4",3401,"3.4",sha,sha,3301));
    must(!VerifiedUpdatePolicy.archive(pkg,signer,3401,"3.5",3401,"3.4",sha,sha,3301));
    URI origin=URI.create(VerifiedUpdatePolicy.MANIFEST);
    must(VerifiedUpdatePolicy.redirect(origin,"https://release-assets.githubusercontent.com/file?jwt=x")!=null);
    must(VerifiedUpdatePolicy.redirect(origin,"https://objects.githubusercontent.com/file")!=null);
    for(String invalid:new String[]{"http://release-assets.githubusercontent.com/f","https://release-assets.githubusercontent.com.attacker/f","https://u@release-assets.githubusercontent.com/f","https://release-assets.githubusercontent.com:443/f","https://release-assets.githubusercontent.com/f#fragment","/redirect","https://attacker.invalid/f"})
      must(VerifiedUpdatePolicy.redirect(origin,invalid)==null);
    System.out.println("VerifiedUpdatePolicy: 25+ fail-closed checks passed.");
  }
}
