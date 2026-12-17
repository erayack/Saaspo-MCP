import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { parsePage } from "../src/parse.js";
import { normalizePage } from "../src/records.js";
import { Directory } from "../src/store.js";
import { collect } from "../scripts/scrape.js";

// Synthetic HTML based on upstream selectors, not a capture of the blocked live site.
const row = (label: string, value: string) => `<div class="meta-grid_row"><div class="meta-grid_first-col">${label}</div><div class="meta-grid_second-col">${value}</div></div>`;
const html = `<html><head><style>body{color:#BADBAD;font-family:Wrong}</style>
  <meta property="article:published_time" content="2026-11-20T10:15:00Z"></head><body>
  <h1>Example Landing Page V2</h1><p class="text-size-small">Verified description &amp; details</p>
  <a href="https://WWW.Example.com/?ref=saaspo.com">Visit website</a>
  <img alt="Sponsor logo" src="https://cdn.example/wrong.png">
  <img alt="Example logo" src="https://cdn.example/logo.png?x=1&amp;y=2">
  ${row("Page type", "<a>Landing</a>")}${row("Industry", "<a>Design</a>")}
  ${row("Stack", "<a>Next.js</a><a>Webflow</a>")}${row("Style", "<a>Bento</a>")}
  ${row("Fonts", '&quot;Family, One&quot;, Geist Mono, Inter Variable<button>Copy</button>')}
  ${row("Colors", '<span>#aBc</span><span data-hex="#1234"></span><i style="background-color:#1020aB"></i><i title="#1020aB80"></i>')}
  ${row("Date Added", "01/12/2026")}${row("Last updated", "31/02/2026")}
  <div class="w-tab-menu"><a data-w-tab="Tab 1">Mobile</a><a data-w-tab="Tab 2">Desktop</a></div>
  <div class="w-tab-pane" data-w-tab="Tab 1"><a class="website-grid_item-link w--current"><img class="website-grid_image" src="https://cdn.example/mobile.png"></a></div>
  <div class="w-tab-pane" data-w-tab="Tab 2"><a class="website-grid_item-link w--current"><img class="website-grid_image" src="https://cdn.example/desktop.png?a=1&amp;b=2"></a></div>
  <a class="website-grid_item-link"><img class="website-grid_image" src="https://cdn.example/related.png"></a>
  <div class="page-picker_component"><a href="/pages/example-landing-page">Original</a></div>
  </body></html>`;

test("extracts source metadata, preserves exact values, and follows screenshot labels", () => {
  const page = parsePage("example-landing-page-v2", html);
  assert.equal(page.name, "Example");
  assert.equal(page.domain, "example.com");
  assert.equal(page.websiteUrl, "https://WWW.Example.com/?ref=saaspo.com");
  assert.equal(page.sourceUrl, "https://saaspo.com/pages/example-landing-page-v2");
  assert.equal(page.description, "Verified description & details");
  assert.equal(page.iconUrl, "https://cdn.example/logo.png?x=1&y=2");
  assert.deepEqual(page.stack, ["Next.js", "Webflow"]);
  assert.deepEqual(page.fonts, ["Family, One", "Geist Mono", "Inter Variable"]);
  assert.deepEqual(page.colors, ["#aBc", "#1234", "#1020aB", "#1020aB80"]);
  assert.equal(page.dateAdded, "2026-12-01");
  assert.equal(page.publishedAt, "2026-11-20T10:15:00Z");
  assert.equal(page.lastUpdated, null);
  assert.equal(page.screenshotMobile, "https://cdn.example/mobile.png");
  assert.equal(page.screenshotDesktop, "https://cdn.example/desktop.png?a=1&b=2");
  assert.equal(page.screenshotFullPage, null);
  assert.ok(page.missingFields.includes("lastUpdated"));
  assert.ok(!page.missingFields.includes("fonts"));
});

test("absent metadata remains absent rather than coming from unrelated page content", () => {
  const page = parsePage("sparse", `<h1>Example Pricing Page</h1>${row("Page type", "<a>Pricing</a>")}
    <footer style="color:#ABCDEF;font-family:Wrong">2026-12-01</footer>`);
  assert.deepEqual(page.fonts, []);
  assert.deepEqual(page.colors, []);
  assert.equal(page.iconUrl, null);
  assert.equal(page.domain, null);
  assert.equal(page.dateAdded, null);
  assert.throws(() => parsePage("blocked", "<h1>Vercel Security Checkpoint</h1>"), /Not a SaaSpo/);
});

test("persists company deduplication, separate designs, sections, and progress across restarts", (t) => {
  const root = mkdtempSync(join(tmpdir(), "saaspo-store-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "directory.sqlite");
  const first = new Directory(path);
  const page = parsePage("example-landing-page-v2", html);
  const original = normalizePage({ slug: "example-landing-page", company: "Example", websiteUrl: "https://example.com/" });
  first.seed([original]);
  first.enqueue([page.sourceUrl, "https://saaspo.com/pages/later"]);
  first.complete(page.sourceUrl, page);
  first.close();
  const reopened = new Directory(path);
  t.after(() => reopened.close());
  reopened.seed([{ slug: page.slug, websiteUrl: page.websiteUrl }]);
  assert.equal(reopened.stats().companies, 1);
  assert.equal(reopened.stats().pages, 2);
  assert.deepEqual(reopened.pending(), ["https://saaspo.com/pages/later"]);
  assert.deepEqual(reopened.pages().find((p) => p.slug === page.slug)!.fonts, ["Family, One", "Geist Mono", "Inter Variable"]);
  const supplements = [
    { slug: original.slug, fonts: ["Source Family"], dateAdded: "2025-04-22" },
    { slug: page.slug, fonts: ["Older Family"], dateAdded: "2024-12-13", iconUrl: "https://cdn.example/older-logo.png" },
  ];
  for (let i = 0; i < 2; i++) reopened.seed(supplements, true);
  const enriched = reopened.pages().find((p) => p.slug === original.slug)!;
  assert.deepEqual(enriched.fonts, ["Source Family"]);
  assert.equal(enriched.dateAdded, "2025-04-22");
  assert.equal(enriched.domain, "example.com");
  assert.equal(enriched.name, "Example");
  assert.ok(!enriched.missingFields.includes("fonts"));
  const preserved = reopened.pages().find((p) => p.slug === page.slug)!;
  assert.deepEqual(preserved.fonts, ["Family, One", "Geist Mono", "Inter Variable"]);
  assert.equal(preserved.dateAdded, "2026-12-01");
  assert.equal(preserved.iconUrl, "https://cdn.example/logo.png?x=1&y=2");
  assert.equal(preserved.screenshotDesktop, "https://cdn.example/desktop.png?a=1&b=2");
  const section = { slug: "example-hero", title: "Example Hero Section", company: "Example", sectionType: "Hero", tags: ["Slider"], screenshots: ["https://cdn.example/hero.png"] };
  reopened.enqueue(["https://saaspo.com/sections/example-hero"]);
  reopened.complete("https://saaspo.com/sections/example-hero", section);
  assert.deepEqual(reopened.sections(), [section]);
});

test("a failed record transaction never advances its checkpoint or changes saved data", (t) => {
  const directory = new Directory(":memory:");
  t.after(() => directory.close());
  const page = parsePage("example", html);
  directory.enqueue([page.sourceUrl]);
  directory.db.exec("CREATE TRIGGER interrupt BEFORE INSERT ON page_metadata BEGIN SELECT RAISE(ABORT,'disk failure'); END");
  assert.throws(() => directory.complete(page.sourceUrl, page), /disk failure/);
  assert.equal(directory.stats().pages, 0);
  assert.equal(directory.stats().companies, 0);
  assert.deepEqual(directory.pending(), [page.sourceUrl]);
  directory.db.exec("DROP TRIGGER interrupt");
  directory.complete(page.sourceUrl, page);
  assert.deepEqual(directory.pending(), []);
  assert.equal(directory.stats().pages, 1);
});

test("access blocks stop collection and a later run resumes only unfinished records", async (t) => {
  const directory = new Directory(":memory:");
  t.after(() => directory.close());
  let blocked = true;
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("robots.txt")) return new Response("User-agent: *\nAllow: /\n");
    if (url.endsWith("sitemap.xml")) return new Response(`<urlset>${["a", "b", "c"].map((slug) => `<url><loc>https://saaspo.com/pages/${slug}</loc></url>`).join("")}</urlset>`);
    if (url.endsWith("/b") && blocked) return new Response("Blocked", { status: 429 });
    return new Response(html);
  }) as typeof fetch;
  await assert.rejects(collect(directory, Infinity, fetcher, async () => {}), /HTTP 429/);
  assert.equal(directory.stats().pages, 1);
  assert.deepEqual(directory.pending(), ["https://saaspo.com/pages/b", "https://saaspo.com/pages/c"]);
  blocked = false;
  await collect(directory, Infinity, fetcher, async () => {});
  assert.equal(directory.stats().pages, 3);
  assert.deepEqual(directory.pending(), []);
  assert.equal(directory.stats().jobs[0].attempts, 4);
});

test("robots exclusions stop collection without replacing saved records", async (t) => {
  const directory = new Directory(":memory:");
  t.after(() => directory.close());
  directory.seed([{ slug: "existing", websiteUrl: "https://example.com" }]);
  directory.enqueue(["https://saaspo.com/pages/disallowed"]);
  const fetcher = (async () => new Response("User-agent: *\nDisallow: /pages/\n")) as typeof fetch;
  await assert.rejects(collect(directory, Infinity, fetcher, async () => {}), /robots.txt disallows/);
  assert.equal(directory.stats().pages, 1);
  assert.deepEqual(directory.pending(), ["https://saaspo.com/pages/disallowed"]);
});

test("saved-HTML CLI import is offline, repeatable, and exports enriched records as JSONL", (t) => {
  const root = mkdtempSync(join(tmpdir(), "saaspo-html-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "saved", "pages"), { recursive: true });
  writeFileSync(join(root, "saved", "pages", "example-landing-page-v2.html"), html);
  const args = ["--import", "tsx", "scripts/scrape.ts", "--db", join(root, "directory.sqlite")];
  for (let i = 0; i < 2; i++) execFileSync(process.execPath, [...args, "--html-dir", join(root, "saved")]);
  const output = execFileSync(process.execPath, [...args, "--export"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const pages = output.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(pages.length, 3092);
  assert.deepEqual(pages.find((page) => page.slug === "example-landing-page-v2").fonts, ["Family, One", "Geist Mono", "Inter Variable"]);
  assert.equal(pages.find((page) => page.slug === "0cred-landing-page").dateAdded, "2025-04-22");
  assert.deepEqual(pages.find((page) => page.slug === "rayon-landing-page-v2").fonts, ["KMR Waldenburg Regular", "Geist Mono"]);
  const stats = JSON.parse(execFileSync(process.execPath, [...args, "--stats"], { encoding: "utf8" }));
  assert.equal(stats.sections, 733);
  assert.equal(stats.jobs[0].count, 1);
});

test("MCP exposes enriched records, searchable fonts and colors, and the bundled dataset", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "saaspo-mcp-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "directory.sqlite");
  const directory = new Directory(path);
  directory.seed([parsePage("example-landing-page-v2", html)]);
  directory.close();
  const client = new Client({ name: "directory-test", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env: { ...process.env, SAASPO_DB: path } as Record<string, string> });
  await client.connect(transport);
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(Array.isArray(result.content));
    const text = result.content.find((item) => item.type === "text");
    assert.ok(text && typeof text.text === "string");
    return JSON.parse(text.text);
  };
  const details = await call("get_page_details", { slug: "example-landing-page-v2" });
  assert.deepEqual(details.stack, ["Next.js", "Webflow"]);
  assert.equal(details.domain, "example.com");
  assert.equal(details.dateAdded, "2026-12-01");
  assert.equal(details.screenshotMobile, "https://cdn.example/mobile.png");
  const results = await call("search_pages", { fonts: ["geist mono"], colors: ["#1020AB"], stack: "Webflow" });
  assert.equal(results.totalMatches, 1);
  assert.equal(results.results[0].slug, "example-landing-page-v2");
  assert.equal((await call("search_pages", { fonts: ["Unknown"] })).totalMatches, 0);
  assert.equal((await call("search_pages", { colors: ["#1020AB00"] })).totalMatches, 0);
  assert.equal((await call("search_pages")).totalMatches, 3092);
  assert.equal((await call("search_sections")).totalMatches, 733);
  assert.equal((await call("get_design_vocabulary")).fonts["Geist Mono"], 3);
  const cal = await call("get_page_details", { slug: "cal-com-landing-page-v4" });
  assert.deepEqual(cal.fonts, ["calSans", "Segoe UI Variable Text"]);
  assert.equal(cal.dateAdded, "2026-11-27");
  assert.deepEqual(cal.colors, []);
  assert.ok(cal.missingFields.includes("colors"));
});
