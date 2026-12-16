// Render docs/assets/og.png, the README banner and five live screenshots into docs/assets/readme/.
// One headless Chrome or Edge, one page visited in turn, killed after 60 s whatever happens.
// Needs Node 22+ (global WebSocket) and ffmpeg on PATH for the WebP/PNG encoding.
//   node scripts/site/readme-shots.mjs
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:http";

const root = resolve(import.meta.dirname, "../..");
const out = join(root, "docs/assets/readme");
mkdirSync(out, { recursive: true });

// Published npm READMEs still load the Pages GIF through GitHub's image proxy.
if (statSync(join(root, "docs/assets/demo.gif")).size >= 5_000_000) throw new Error("Keep the demo GIF under 5 MB");

const browsers = [
  process.env.FRAMELENS_BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const browser = browsers.find((b) => existsSync(b));
if (!browser) throw new Error("No Chrome or Edge found; set FRAMELENS_BROWSER.");

const shots = [
  { page: "/scripts/site/banner.html", selector: ".banner", name: "banner", scale: 1, pad: 0 },
  { page: "/scripts/site/og.html", selector: ".og", name: "og", scale: 1, pad: 0 },
  { selector: ".hero", name: "loupe", scale: 1.5, pad: 16 },
  { selector: "#goals .contact", name: "contact-sheet", scale: 2, pad: 12 },
  { selector: "#goals .sources", name: "proof", scale: 1.5, pad: 24 },
  { selector: "#export .curve", name: "export", scale: 2, pad: 16 },
  { selector: "#export .targets", name: "readings", scale: 2, pad: 16 },
];

// Serve just the public site and the two templates. Video scrubbing needs byte ranges.
const types = { html: "text/html", css: "text/css", js: "text/javascript", json: "application/json", svg: "image/svg+xml", png: "image/png", webp: "image/webp", jpg: "image/jpeg", csv: "text/csv", mp4: "video/mp4", webm: "video/webm" };
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  const ext = path.split(".").at(-1);
  const file = join(root, path);
  if (!Object.hasOwn(types, ext) || !/^\/(docs|scripts\/site)\/[\w/-]+\.\w+$/.test(path) || !existsSync(file)) return res.writeHead(404).end();
  const data = readFileSync(file);
  res.setHeader("Content-Type", types[ext]);
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
  if (!range) return res.end(data);
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
  if (start > end) return res.writeHead(416).end();
  res.writeHead(206, { "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${data.length}`, "Content-Length": end - start + 1 });
  res.end(data.subarray(start, end + 1));
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const origin = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), "framelens-shots-"));
const chrome = spawn(browser, [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,4000", "about:blank",
], { stdio: "ignore" });
const killer = setTimeout(() => { console.error("timed out"); chrome.kill(); process.exit(1); }, 60_000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let port;
for (let i = 0; i < 100 && !port; i++) {
  try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(100); }
}
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
const events = [];
ws.addEventListener("message", (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } else events.push(msg);
});
const send = (method, params = {}) => new Promise((ok, fail) => {
  const n = ++id;
  pending.set(n, (msg) => (msg.error ? fail(new Error(`${method}: ${msg.error.message}`)) : ok(msg.result)));
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
let current = "";
try {
  for (const shot of shots) {
    const page = shot.page ?? "/docs/index.html";
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: shot.scale, mobile: false });
    if (current !== page) {
      events.length = 0;
      await send("Page.navigate", { url: origin + page });
      for (let i = 0; i < 150 && !events.some((e) => e.method === "Page.loadEventFired"); i++) await sleep(100);
      if (!shot.page) {
        await evaluate(`(async () => {
          const deck = document.querySelector(".deck");
          const film = document.querySelector("#film");
          for (let i = 0; deck.hidden && i < 100; i++) await new Promise(r => setTimeout(r, 50));
          if (deck.hidden) throw new Error("Film or reading.json unavailable");
          if (/[\u2190-\u21ff\u27f0-\u27ff]/u.test(document.body.textContent)) {
            throw new Error("Use a Lucide SVG for UI arrows");
          }
          if (document.querySelectorAll(".assembly figure").length !== 4 || document.querySelectorAll(".beats .cue").length !== 4
              || document.querySelector("#edit button, #edit [download], section#use-cases"))
            throw new Error("Expected four scroll-driven steps");
          // The README on npm 2.4.1 links directly to #use-cases.
          if (!document.querySelector("#examples h2#use-cases")) throw new Error("Missing legacy examples link");
          const clips = new Set();
          if (document.querySelector(".transport a, #expand, .toggle-rail")) throw new Error("Extra player controls");
          if (document.querySelectorAll(".sheet button").length !== 12 || document.querySelectorAll(".library [role=tab]").length !== 8)
            throw new Error("Missing samples or video examples");
          for (const option of document.querySelectorAll(".library [role=tab]")) {
            option.click();
            const panel = document.getElementById(option.getAttribute("aria-controls"));
            const clip = panel.querySelector("video");
            if (panel.hidden || !document.getElementById(panel.querySelector("[data-copy]").dataset.copy)?.textContent
                || !clip?.poster || !clip.muted || !panel.querySelector(".clip-toggle"))
              throw new Error("Example, clip or prompt unavailable");
            const poster = new Image();
            poster.src = clip.poster;
            await poster.decode();
            if (!clip.getAttribute("src") || !(await fetch(clip.src, { method: "HEAD" })).ok)
              throw new Error("Missing " + clip.src);
            clips.add(clip.src);
          }
          if (clips.size !== 8) throw new Error("Expected a different video for each example");
          document.getElementById("tab-promo").click();
          document.querySelector(".sheet button").click();
          const still = document.getElementById("still");
          if (!still.open || !still.querySelector("img").src.endsWith("wiki-12.webp")) throw new Error("Wrong sample");
          still.close();
          for (const use of document.querySelectorAll("svg.icon use, svg.brand use")) {
            if (use.closest("svg").getClientRects().length && !use.getBBox().width) {
              throw new Error("Missing icon " + use.getAttribute("href"));
            }
          }
          const scrub = document.querySelector("#scrub");
          const seeked = new Promise(r => film.addEventListener("seeked", r, { once: true }));
          scrub.value = "12";
          scrub.dispatchEvent(new Event("input"));
          await seeked;
          if (!film.paused || +scrub.value !== 12) throw new Error("Frame 12 unavailable");
        })()`);
      }
      await evaluate(`(async () => {
        await document.fonts.ready;
        if (!(await document.fonts.load('700 64px Panchang')).length) throw new Error("Panchang unavailable");
        await Promise.all([...document.images].map(img => {
          img.loading = 'eager';
          return img.decode().catch(() => { throw new Error("Could not load " + img.src); });
        }));
      })()`);
      await sleep(500);
      current = page;
    }
    const box = await evaluate(`(async () => {
      const section = document.querySelector(${JSON.stringify(shot.selector)});
      section.scrollIntoView({ block: "center", behavior: "instant" });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const r = section.getBoundingClientRect();
      if (!r.width || !r.height) throw new Error("Hidden section");
      const x = Math.max(0, r.left - ${shot.pad});
      const y = Math.max(0, r.top - ${shot.pad});
      return { x, y: y + scrollY, width: Math.min(r.right + ${shot.pad}, document.documentElement.clientWidth) - x, height: r.bottom + ${shot.pad} - y };
    })()`);
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...box, scale: 1 } });
    const raw = join(profile, `${shot.name}.png`);
    writeFileSync(raw, Buffer.from(data, "base64"));
    const file = shot.name === "og" ? join(root, "docs/assets/og.png") : join(out, `${shot.name}.${shot.page ? "png" : "webp"}`);
    const args = shot.page ? ["-pix_fmt", "rgb24", "-compression_level", "9"] : ["-c:v", "libwebp", "-quality", "86", "-compression_level", "6"];
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", raw, ...args, file]);
    const bytes = statSync(file).size;
    if (!shot.page && bytes < 5000) throw new Error(`Unexpectedly small screenshot of ${shot.selector}`);
    if (shot.page && bytes >= 1_000_000) throw new Error(`${file} must fit in 1 MB`);
    console.log(`${shot.name}: ${Math.round(box.width * shot.scale)}×${Math.round(box.height * shot.scale)} · ${bytes} bytes → ${file}`);
  }
} finally {
  clearTimeout(killer);
  ws.close();
  chrome.kill();
  server.close();
  server.closeAllConnections();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
