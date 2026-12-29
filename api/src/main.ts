import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory, APP_GUARD } from "@nestjs/core";
import { ThrottlerModule, ThrottlerGuard } from "@nestjs/throttler";
import { ServeStaticModule } from "@nestjs/serve-static";
import { resolve } from "node:path";
import { IdentityModule } from "./identity.js";
import { DirectoryModule } from "./directory.js";
import { VisitsModule } from "./visits.js";
@Module({
  imports: [
    ServeStaticModule.forRoot({ rootPath: resolve("../client/build/web") }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 20 }]),
    IdentityModule,
    DirectoryModule,
    VisitsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class App {}
export async function build() {
  const app = await NestFactory.create<
    import("@nestjs/platform-express").NestExpressApplication
  >(App, { logger: ["error"] });
  app.setGlobalPrefix("api");
  app.useBodyParser("json", { limit: "32kb" });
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
