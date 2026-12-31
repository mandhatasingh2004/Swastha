import {
  Controller,
  Get,
  NotFoundException,
  StreamableFile,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const path = resolve("mobile-release/patient.apk");
const metadata = JSON.parse(
  readFileSync(resolve("mobile-release/release.json"), "utf8"),
);
const available =
  existsSync(path) &&
  createHash("sha256").update(readFileSync(path)).digest("hex") ===
    metadata.sha256;
@Controller("mobile")
export class Releases {
  @Get("release") release() {
    if (!available) throw new NotFoundException();
    return metadata;
  }
  @Get("apk") download() {
    this.release();
    return new StreamableFile(createReadStream(path), {
      type: "application/vnd.android.package-archive",
      disposition: 'attachment; filename="Swastha-Care.apk"',
    });
  }
}
