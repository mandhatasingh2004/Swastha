// Usage from repository root: node deploy/package.mjs /absolute/new-build.apk
// For web-only releases, omit the path to preserve the public version.
import {readFileSync,writeFileSync,mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const dest=mkdtempSync(join(tmpdir(),"swastha-"));
const archive=execFileSync("git",["archive","HEAD","Dockerfile",".dockerignore","railway.json","api","portal"],{maxBuffer:64000000});
execFileSync("tar",["xf","-","-C",dest],{input:archive});
const dir=join(dest,"api/mobile-release");
const m=JSON.parse(readFileSync(join(dir,"release.json")));
const apk=process.argv[2]?readFileSync(process.argv[2]):await (async()=>{
const response=await fetch("https://swastha.up.railway.app/api/mobile/apk",{redirect:"error"});
assert.equal(response.status,200);
return Buffer.from(await response.arrayBuffer());
})();
assert.equal(createHash("sha256").update(apk).digest("hex"),m.sha256,"Release mismatch. Check committed manifest and signed APK.");
writeFileSync(join(dir,"patient.apk"),apk);
console.log(dest);
