import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../vite.config";
import { nanoid } from "nanoid";
import { injectHostMeta } from "./siteHostConfig";
import { applyPageHead, isIndexableHost, resolvePage, robotsTxt, sitemapXml } from "./seo/pageHead";

const viteLogger = createLogger();

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  registerSeoFiles(app);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html",
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`,
      );
      const html = await vite.transformIndexHtml(url, template);
      const page = resolvePage(url);
      res
        .status(page.status)
        .set({ "Content-Type": "text/html" })
        .end(injectHostMeta(applyPageHead(html, page, { indexableHost: isIndexableHost(req.hostname) }), req));
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath = path.resolve(import.meta.dirname, "public");

  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  registerSeoFiles(app);
  app.use(express.static(distPath, { index: false }));

  // Fall through to index.html, with this page's own head tags and status.
  const template = fs.readFileSync(path.resolve(distPath, "index.html"), "utf-8");
  app.use("*", (req, res) => {
    const page = resolvePage(req.originalUrl);
    res
      .status(page.status)
      .set({ "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "public, max-age=0" })
      .send(injectHostMeta(applyPageHead(template, page, { indexableHost: isIndexableHost(req.hostname) }), req));
  });
}

/** robots.txt and sitemap.xml, built from the public page list. */
function registerSeoFiles(app: Express) {
  app.get("/robots.txt", (req, res) => {
    res.type("text/plain").send(robotsTxt({ indexableHost: isIndexableHost(req.hostname) }));
  });
  app.get("/sitemap.xml", (_req, res) => {
    res.type("application/xml").send(sitemapXml());
  });
}
