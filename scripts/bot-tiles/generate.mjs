// Builds the pictures the LegalNote meeting bot shows as its camera tile.
// Run: node scripts/bot-tiles/generate.mjs
// Writes the JPEGs next to this file (for review) and server/services/botTileImages.ts,
// which the server sends to Recall.ai. Re-run after changing wording or design.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const logo = readFileSync(join(here, "logo-black.png")).toString("base64");

// Recall: 16:9 JPEG at 1280x720 (meeting apps cap the bot's camera there), quality 85-95,
// under 1.3MB, bold text of at least 50px, few gradients (video compression blurs them).
// Drawn at 2560x1440 and scaled down for sharp edges, as Recall recommends.
// Google Meet crops tiles to square or taller (a 3-person grid shows about the centre 540px),
// so content stays inside the centre 470px. Words follow the website headline: Gilda Display, the key phrase in gilt.
const TILES = {
  awaiting_consent: { mark: "dot", lead: "Awaiting", gilt: "consent" },
  consent_confirmed: { mark: "check", lead: "Consent", gilt: "confirmed" },
  recording_for_notes: { mark: "dot", lead: "Recording", gilt: "for notes" },
};

function page({ mark, lead, gilt }) {
  const markHtml =
    mark === "check"
      ? `<span class="check">&#10003;</span>`
      : `<span class="dot"></span>`;
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Gilda+Display&family=JetBrains+Mono:wght@500&display=block" rel="stylesheet">
<style>
  html,body{margin:0;width:1280px;height:720px;overflow:hidden}
  /* Near-solid background: compresses cleanly in a video call. */
  body{background:#16100B;color:#FBF8F3;display:flex;align-items:center;justify-content:center}
  body::before{content:"";position:absolute;inset:0;
    background:radial-gradient(ellipse 60% 70% at 50% 50%,rgba(201,160,78,.10),transparent 70%)}
  /* The glass panel: lit top edge, faint sheen, deep shadow. */
  .glass{position:relative;width:470px;height:640px;box-sizing:border-box;border-radius:36px;
    display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:linear-gradient(160deg,rgba(255,244,220,.10) 0%,rgba(255,244,220,.035) 42%,rgba(255,244,220,.02) 100%);
    border:1.5px solid rgba(230,201,135,.30);
    box-shadow:inset 0 1.5px 0 rgba(255,240,200,.55),inset 0 -1px 0 rgba(0,0,0,.35),
      0 30px 60px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.4)}
  /* Gloss: a crisp reflection across the top third of the glass. */
  .glass::before{content:"";position:absolute;left:1.5px;right:1.5px;top:1.5px;height:31%;
    border-radius:34px 34px 60% 60% / 34px 34px 28px 28px;
    background:linear-gradient(180deg,rgba(255,248,230,.13),rgba(255,248,230,.02));pointer-events:none}
  .rec{display:flex;align-items:center;gap:14px;font:700 28px/1 "JetBrains Mono",monospace;letter-spacing:.24em;
    color:#EFE3D0;padding:12px 26px 12px 22px;border:2px solid rgba(230,201,135,.55);border-radius:999px;
    background:rgba(22,16,11,.55);box-shadow:inset 0 1px 0 rgba(255,240,200,.25)}
  .rec i{width:16px;height:16px;border-radius:50%;background:#E8432B;display:block;
    box-shadow:0 0 0 3px rgba(232,67,43,.25)}
  .logo{margin-top:44px;width:390px;height:121px;
    background:linear-gradient(180deg,#FFF3CF 0%,#F0D48F 38%,#C99A45 52%,#E2C075 78%,#F6E2A8 100%);
    -webkit-mask:url(data:image/png;base64,${logo}) center/contain no-repeat;
    mask:url(data:image/png;base64,${logo}) center/contain no-repeat;
    filter:drop-shadow(0 2px 0 rgba(0,0,0,.45))}
  .rule{margin:36px 0 32px;width:140px;height:2px;background:#C9A04E;opacity:.75}
  .status{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;font:400 60px/1.05 "Gilda Display",Georgia,serif;white-space:nowrap;
    -webkit-text-stroke:1px currentColor;text-shadow:0 2px 0 rgba(0,0,0,.45)}
  .gilt{color:#EBCB82;-webkit-text-stroke:1px #EBCB82}
  .status .lead{display:flex;align-items:center;gap:18px;margin-left:-40px}
  .dot{width:22px;height:22px;border-radius:50%;background:#E8432B;display:block;
    box-shadow:0 0 0 4px rgba(232,67,43,.22)}
  .check{color:#A9D4AB;font:700 54px/1 Georgia,serif;-webkit-text-stroke:0}
</style></head><body><div class="glass">
  <div class="rec"><i></i>REC</div>
  <div class="logo"></div>
  <div class="rule"></div>
  <div class="status"><span class="lead">${markHtml}<span>${lead}</span></span><span class="gilt">${gilt}</span></div>
</div></body></html>`;
}

// Uses an installed Chrome when CHROME_PATH is set (the bundled one may not launch).
const browser = await puppeteer.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: true } : {},
);
const out = {};
try {
  const tab = await browser.newPage();
  await tab.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
  const shrink = await browser.newPage();
  for (const [key, tile] of Object.entries(TILES)) {
    await tab.setContent(page(tile), { waitUntil: "load", timeout: 60000 });
    await tab.evaluate(() => document.fonts.ready);
    // Google Meet crops tiles to square or taller: everything must sit inside the centre 470px.
    const widest = await tab.evaluate(() =>
      Math.max(...[".glass", ".rec", ".logo", ".status"].map((s) => document.querySelector(s).getBoundingClientRect().width)),
    );
    if (widest > 470) throw new Error(`${key}: content is ${Math.round(widest)}px wide, over the 470px safe area`);
    // Draw at 2560x1440, then scale down to 1280x720 with the browser's high-quality filter.
    const big = Buffer.from(await tab.screenshot({ type: "png" })).toString("base64");
    const dataUrl = await shrink.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = 1280;
      c.height = 720;
      const ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, 1280, 720);
      return c.toDataURL("image/jpeg", 0.94);
    }, `data:image/png;base64,${big}`);
    const jpg = Buffer.from(dataUrl.split(",")[1], "base64");
    if (jpg.length > 1_300_000) throw new Error(`${key}: ${jpg.length} bytes, over Recall's 1.3MB limit`);
    writeFileSync(join(here, `${key}.jpg`), jpg);
    out[key] = Buffer.from(jpg).toString("base64");
    console.log(`${key}.jpg ${Math.round(jpg.length / 1024)} KB`);
  }
} finally {
  await browser.close();
}

const ts = `// Generated by scripts/bot-tiles/generate.mjs. Do not edit by hand.
// JPEG pictures (base64) the LegalNote bot shows as its camera tile in a meeting.

export const BOT_TILE_JPEG_BASE64 = {
${Object.entries(out)
  .map(([k, v]) => `  ${k}: "${v}",`)
  .join("\n")}
} as const;
`;
writeFileSync(join(root, "server", "services", "botTileImages.ts"), ts);
console.log("wrote server/services/botTileImages.ts");
