#!/usr/bin/env bash
# Private builds for the existing ARM64 channel. Never use a debug certificate.
set -euo pipefail
: "${SWASTHA_KEYSTORE:?Set the absolute path to the existing private keystore}"
: "${SWASTHA_STORE_PASS:?Supply the keystore password via a secret manager}"
test -f "$SWASTHA_KEYSTORE"
(cd client && flutter analyze && flutter test && flutter build apk --release --target-platform android-arm64)
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
zipalign -P 16 -f 4 client/build/app/outputs/flutter-apk/app-release.apk "$staging/aligned.apk"
apksigner sign --ks "$SWASTHA_KEYSTORE" --ks-pass env:SWASTHA_STORE_PASS --out "$staging/patient.apk" "$staging/aligned.apk"
apksigner verify --print-certs "$staging/patient.apk" | grep -F 'certificate SHA-256 digest: a6c42570e80ddec301b0b2729b5e2fb648401ad4e5bd508c1abe6310955dd7b2'
aapt dump badging "$staging/patient.apk" > "$staging/package"
node --input-type=module - "$staging" <<'JS'
import {readFileSync,writeFileSync,copyFileSync} from "node:fs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const root=process.argv[2],dir="api/mobile-release";
const [_,version,code]=readFileSync("client/pubspec.yaml","utf8").match(/^version: ([0-9.]+)\+(\d+)/m);
assert.ok(readFileSync(root+"/package","utf8").startsWith("package: name='in.swastha.patient' versionCode='"+code+"' versionName='"+version+"'"));
const manifest=dir+"/release.json";
assert.ok(Number(code)>JSON.parse(readFileSync(manifest)).versionCode,"Increase build number");
const sha256=createHash("sha256").update(readFileSync(root+"/patient.apk")).digest("hex");
copyFileSync(root+"/patient.apk",dir+"/patient.apk");
writeFileSync(manifest,JSON.stringify({versionCode:Number(code),versionName:version,sha256,notes:process.env.RELEASE_NOTES||"Swastha Care "+version},null,2)+"\n");
JS
