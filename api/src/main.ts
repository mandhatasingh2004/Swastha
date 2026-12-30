import { Connect } from "./connect.js";
import { Guide } from "./guide.js";
import { Billing } from "./billing.js";
import { RecordsModule } from "./records.js";
import { CareModule } from "./care.js";
import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory, APP_GUARD } from "@nestjs/core";
import { ThrottlerModule, ThrottlerGuard } from "@nestjs/throttler";
import { ServeStaticModule } from "@nestjs/serve-static";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { IdentityModule } from "./identity.js";
import { DirectoryModule } from "./directory.js";
import { VisitsModule } from "./visits.js";
@Module({
  imports: [
    ServeStaticModule.forRoot({ rootPath: resolve("../client/build/web") }),
    ThrottlerModule.forRoot([
      { ttl: 60000, limit: process.env.NODE_ENV === "test" ? 120 : 20 },
    ]),
    IdentityModule,
    DirectoryModule,
    VisitsModule,
    CareModule,
    RecordsModule,
  ],
  controllers: [Billing, Guide, Connect],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class App {}
export async function build() {
  const app = await NestFactory.create<
    import("@nestjs/platform-express").NestExpressApplication
  >(App, { logger: ["error"] });
  // Compress public bundles once per process. Never compress or cache clinical responses here.
  const assets = new Map<string, Buffer>();
  for (const file of [
    "three.core.js",
    "three.module.js",
    "scene.js",
    "journey.js",
    "ui.js",
    "style.css",
  ]) {
    assets.set(
      "/" + file,
      gzipSync(readFileSync(resolve("../portal", file)), { level: 6 }),
    );
  }
  app.use((req: any, res: any, next: any) => {
    const data = assets.get(req.path);
    if (!data || !["HEAD", "GET"].includes(req.method)) return next();
    res.vary("Accept-Encoding");
    res.set(
      "Cache-Control",
      req.path.startsWith("/three.")
        ? "public, max-age=86400"
        : "public, max-age=0, must-revalidate",
    );
    if (req.acceptsEncodings("gzip", "identity") !== "gzip") return next();
    res.type(req.path.endsWith(".css") ? "text/css" : "application/javascript");
    res.set("Content-Encoding", "gzip");
    return res.send(data);
  });
  app.useStaticAssets(resolve("../portal"));
  app
    .getHttpAdapter()
    .get("/flutter.html", (_req: any, res: any) => res.redirect("/"));
  app.setGlobalPrefix("api");
  app.useBodyParser("json", { limit: "6mb" });
  app.use("/api", (req: any, res: any, next: any) => {
    res.set("Cache-Control", "no-store");
    if (
      req.method === "POST" &&
      (!req.is("application/json") ||
        !req.body ||
        Array.isArray(req.body) ||
        typeof req.body !== "object" ||
        (req.headers.origin && req.headers.origin !== process.env.WEB_ORIGIN))
    )
      return res.status(403).json({ message: "Invalid request or origin." });
    next();
  });
  return app;
}
if (process.env.NODE_ENV !== "test") {
  if (!process.env.DATABASE_URL || !process.env.WEB_ORIGIN)
    throw Error("Configure DATABASE_URL and WEB_ORIGIN");
  await (
    await build()
  ).listen(Number(process.env.PORT || 3000), process.env.HOST || "127.0.0.1");
}
