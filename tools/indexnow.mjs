#!/usr/bin/env node
// Tells IndexNow search engines (Bing, Yandex, Seznam, Naver…) which pages
// changed, so they recrawl within minutes instead of weeks. Bing's index is
// what ChatGPT search and Microsoft Copilot answer from, so this is the fastest
// way to get new guides in front of those assistants.
//
//   node tools/indexnow.mjs a.html b.html     submit these pages
//   node tools/indexnow.mjs --all             submit every URL in sitemap.xml
//   node tools/indexnow.mjs --dry-run ...     print the payload, send nothing
//
// The key is public by design: IndexNow proves site ownership by fetching
// https://lumelive.co.in/<key>.txt, which must contain the key itself.
import fs from "node:fs";

const HOST = "lumelive.co.in";
const KEY = "4de07a83d2b72f8c82ebd25ae671a16a";
const ORIGIN = "https://" + HOST + "/";
const NO_INDEX = /^(admin|dashboard|account|checkout|payment|thank-you|404)/i;

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
let urls;
if (args.includes("--all")) {
  const xml = fs.readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
} else {
  const inSitemap = new Set(
    [...fs.readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  );
  urls = args
    .filter((a) => !a.startsWith("--") && a.endsWith(".html") && !a.includes("/") && !NO_INDEX.test(a))
    .map((f) => (f === "index.html" ? ORIGIN : ORIGIN + f))
    // Only pages we want indexed: anything outside the sitemap is skipped.
    .filter((u) => inSitemap.has(u) || u === ORIGIN);
}
urls = [...new Set(urls)].slice(0, 10000);
if (!urls.length) {
  console.log("indexnow: nothing to submit");
  process.exit(0);
}
const body = { host: HOST, key: KEY, keyLocation: ORIGIN + KEY + ".txt", urlList: urls };
if (dry) {
  console.log(JSON.stringify(body, null, 2));
  process.exit(0);
}
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});
// 200 and 202 both mean accepted. Anything else is reported but does not fail
// the deploy: a search-engine hiccup must never block the site.
console.log("indexnow: " + res.status + " for " + urls.length + " URL(s)");
