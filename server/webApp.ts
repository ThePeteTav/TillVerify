// What phones need to add TillVerify to the home screen.
import type { Express, Response } from "express";

const ICONS = [
  { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
  { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

// `home` is the page the installed app opens on.
function send(res: Response, home: string) {
  res.type("application/manifest+json").send(JSON.stringify({
    id: home,
    name: "TillVerify",
    short_name: "TillVerify",
    start_url: home,
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: ICONS,
  }));
}

export function registerWebApp(app: Express) {
  app.get("/manifest.json", (_req, res) => send(res, "/"));
  // Installed from a company's /c/ link, the app opens that company's page.
  // (On <company>.tillverify.com the front page is already theirs.)
  app.get("/c/:slug/manifest.json", (req, res, next) => {
    if (!/^[a-z0-9-]{1,63}$/i.test(req.params.slug)) return next();
    send(res, `/c/${req.params.slug}`);
  });
}
