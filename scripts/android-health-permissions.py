"""Restrict generated Android manifests and check the packaged APK's permissions."""

import argparse
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET

ANDROID = "http://schemas.android.com/apk/res/android"
TOOLS = "http://schemas.android.com/tools"
NAME = f"{{{ANDROID}}}name"
NODE = f"{{{TOOLS}}}node"
HEALTH_PREFIX = "android.permission.health."
ALLOWED = {f"{HEALTH_PREFIX}{suffix}" for suffix in ("READ_STEPS", "READ_HEALTH_DATA_HISTORY")}
PERMISSION_TAGS = {"uses-permission", "uses-permission-sdk-23", "uses-permission-sdk-m"}

ET.register_namespace("android", ANDROID)
ET.register_namespace("tools", TOOLS)


def configure(app_path: Path, plugin_path: Path) -> None:
    app = ET.parse(app_path, parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)))
    root = app.getroot()
    if root.tag != "manifest" or root.find("application") is None:
        raise ValueError(f"{app_path}: missing manifest/application")
    library = ET.parse(plugin_path).getroot()
    library_health = {
        (element.tag, element.get(NAME))
        for element in library
        if element.tag in PERMISSION_TAGS and element.get(NAME, "").startswith(HEALTH_PREFIX)
    }
    if ("uses-permission", f"{HEALTH_PREFIX}READ_STEPS") not in library_health:
        raise ValueError(f"{plugin_path}: expected Health Connect steps permission not found")

    # Put the policy in the app manifest. Its merge priority is higher than
    # library manifests; leave the dependency itself and rationale UI untouched.
    excluded = {(tag, name) for tag, name in library_health if tag != "uses-permission" or name not in ALLOWED}
    for element in list(root):
        if element.tag in PERMISSION_TAGS and element.get(NAME, "").startswith(HEALTH_PREFIX):
            if element.get(NAME) not in ALLOWED or element.tag != "uses-permission":
                excluded.add((element.tag, element.get(NAME)))
            root.remove(element)
    at = list(root).index(root.find("application"))
    for name in sorted(ALLOWED):
        root.insert(at, ET.Element("uses-permission", {NAME: name}))
        at += 1
    for tag, name in sorted(excluded):
        root.insert(at, ET.Element(tag, {NAME: name, NODE: "remove"}))
        at += 1
    ET.indent(app, space="    ")
    app.write(app_path, encoding="utf-8", xml_declaration=True)


def verify(aapt: Path, apk: Path) -> None:
    result = subprocess.run([aapt, "dump", "permissions", apk], capture_output=True, check=True, text=True)
    packaged = {
        permission
        for line in result.stdout.splitlines()
        if line.lstrip().startswith("uses-permission")
        for permission in re.findall(r"'(android\.permission\.health\.[A-Z0-9_]+)'", line)
    }
    unexpected, missing = packaged - ALLOWED, ALLOWED - packaged
    if unexpected or missing:
        raise ValueError(
            f"{apk}: invalid Health Connect permissions; "
            f"unexpected={sorted(unexpected)}, missing={sorted(missing)}"
        )
    print(f"{apk}: verified Health Connect manifest ({', '.join(sorted(packaged))})")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    sub = cli.add_subparsers(dest="action", required=True)
    configure_cmd = sub.add_parser("configure")
    configure_cmd.add_argument("app_manifest", type=Path)
    configure_cmd.add_argument("plugin_manifest", type=Path)
    verify_cmd = sub.add_parser("verify")
    verify_cmd.add_argument("aapt", type=Path)
    verify_cmd.add_argument("apk", type=Path)
    args = cli.parse_args()
    if args.action == "configure":
        configure(args.app_manifest, args.plugin_manifest)
    else:
        verify(args.aapt, args.apk)
