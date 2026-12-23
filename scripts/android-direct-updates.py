"""Configure direct-download updater only when explicitly selected; verify store APK has no installer permission."""
import argparse
from pathlib import Path
import subprocess
import shutil
import xml.etree.ElementTree as ET

A="http://schemas.android.com/apk/res/android"
T="http://schemas.android.com/tools"
N=f"{{{A}}}name"
ET.register_namespace("android",A); ET.register_namespace("tools",T)
PERM="android.permission.REQUEST_INSTALL_PACKAGES"
SILENT="android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION"
PLUGIN="AppAutoUpdatePlugin"
JAVA_FILES=("VerifiedUpdatePolicy.java","VerifiedUpdateFiles.java","AppUpdateDownloadWorker.java","AppAutoUpdatePlugin.java","DirectUpdateFileProvider.java")
ROOT=Path(__file__).resolve().parents[1]
def configure(project:Path):
    main=project/"app/src/main"; manifest=main/"AndroidManifest.xml"
    xml=ET.parse(manifest); root=xml.getroot(); app=root.find("application")
    if app is None: raise ValueError("application missing")
    tags=("uses-permission","uses-permission-sdk-23")
    if any(e.get(N)==SILENT for e in root if e.tag in tags):
        raise ValueError("silent install not allowed in this candidate")
    if not any(e.get(N)==PERM for e in root if e.tag in tags):
        root.insert(list(root).index(app),ET.Element("uses-permission",{N:PERM}))
    if not any(e.get(N)=="android.permission.ACCESS_NETWORK_STATE" for e in root if e.tag in tags):
        root.insert(list(root).index(app),ET.Element("uses-permission",{N:"android.permission.ACCESS_NETWORK_STATE"}))
    authority="${applicationId}.updatefiles"
    if not any(e.get(f"{{{A}}}authorities")==authority for e in app):
        provider=ET.SubElement(app,"provider",{N:".DirectUpdateFileProvider",f"{{{A}}}authorities":authority,
            f"{{{A}}}exported":"false",f"{{{A}}}grantUriPermissions":"true"})
        ET.SubElement(provider,"meta-data",{N:"android.support.FILE_PROVIDER_PATHS",f"{{{A}}}resource":"@xml/forma_update_paths"})
    queries=root.find("queries")
    if queries is None: queries=ET.SubElement(root,"queries")
    if not any(i.find("data") is not None and i.find("data").get(f"{{{A}}}mimeType")=="application/vnd.android.package-archive" for i in queries.findall("intent")):
        intent=ET.SubElement(queries,"intent"); ET.SubElement(intent,"action",{N:"android.intent.action.VIEW"})
        ET.SubElement(intent,"data",{f"{{{A}}}mimeType":"application/vnd.android.package-archive"})
    ET.indent(xml,space="    ");xml.write(manifest,encoding="utf-8",xml_declaration=True)
    res=main/"res/xml";res.mkdir(parents=True,exist_ok=True)
    (res/"forma_update_paths.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="'+A+'"><files-path name="update" path="forma-install-ready/" /></paths>\n')
    java=main/"java/ru/forma/app";java.mkdir(parents=True,exist_ok=True)
    for name in JAVA_FILES:shutil.copyfile(ROOT/"native/android/direct"/name,java/name)
    activity=java/"MainActivity.java";text=activity.read_text()
    if "registerPlugin("+PLUGIN+".class);" not in text:
        anchor="registerPlugin(AppUpdateInfoPlugin.class);"
        if anchor not in text:raise ValueError("unexpected MainActivity")
        activity.write_text(text.replace(anchor,anchor+"\n    registerPlugin("+PLUGIN+".class);"))
def verify(aapt:Path,apk:Path,channel:str):
    result=subprocess.run([aapt,"dump","permissions",apk],check=True,capture_output=True,text=True).stdout
    has=PERM in result;silent=SILENT in result
    if silent or has!=(channel=="direct"):raise ValueError(f"{channel}: wrong installer permissions")
    print(f"{channel}: installer permission verified (request={has}, silent={silent})")
if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__);sub=cli.add_subparsers(dest="action",required=True)
    conf=sub.add_parser("configure");conf.add_argument("project",type=Path)
    ver=sub.add_parser("verify");ver.add_argument("aapt",type=Path);ver.add_argument("apk",type=Path);ver.add_argument("channel",choices=("store","direct"))
    args=cli.parse_args()
    if args.action=="configure":configure(args.project)
    else:verify(args.aapt,args.apk,args.channel)
