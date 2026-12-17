import * as cheerio from "cheerio";
import robotsParser from "robots-parser";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { Directory, databasePath } from "../src/store.js";
import { parsePage, parseSection } from "../src/parse.js";

const ORIGIN = "https://saaspo.com";
const USER_AGENT = "saaspo-mcp/0.1";
const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

function log(event: string, fields: object = {}) {
  console.error(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
}

class AccessBlocked extends Error {}

function publicUrl(value: string): string {
  const url = new URL(value);
  if (url.origin !== ORIGIN || url.username || url.password) throw new Error("Only public saaspo.com URLs are supported");
  return url.href;
}

async function responseText(response: Response): Promise<string> {
  if ([401, 403, 429].includes(response.status)) throw new AccessBlocked(`Access blocked: HTTP ${response.status}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html = await response.text();
  if (/Vercel Security Checkpoint|cf-chl-|Just a moment\.\.\./i.test(html)) throw new AccessBlocked("Security challenge returned instead of content");
  return html;
}

/** Sequential public collection. Checkpoints commit with records; access blocks stop the run. */
export async function collect(
  directory: Directory,
  limit = Infinity,
  fetcher: typeof fetch = fetch,
  wait: (ms: number) => Promise<unknown> = pause,
): Promise<void> {
  const request = (url: string) => fetcher(publicUrl(url), {
    headers: { "User-Agent": USER_AGENT }, redirect: "error", signal: AbortSignal.timeout(30_000),
  });
  const robotsUrl = `${ORIGIN}/robots.txt`;
  const robotsResponse = await request(robotsUrl);
  const robots = robotsParser(robotsUrl, robotsResponse.status === 404 ? "" : await responseText(robotsResponse));
  const delay = Math.max(1000, (robots.getCrawlDelay(USER_AGENT) || 0) * 1000);
  const fetchText = async (url: string) => {
    if (robots.isAllowed(publicUrl(url), USER_AGENT) === false) throw new AccessBlocked(`robots.txt disallows ${url}`);
    await wait(delay);
    return responseText(await request(url));
  };
  if (!directory.pending().length) {
    const visited = new Set<string>();
    const discover = async (url: string): Promise<string[]> => {
      if (visited.has(url)) return [];
      visited.add(url);
      const xml = cheerio.load(await fetchText(url), { xmlMode: true });
      if (!xml("sitemapindex,urlset").length) throw new Error("Expected a sitemap XML document");
      const urls = xml("loc").map((_, loc) => publicUrl(xml(loc).text().trim())).get();
      if (xml("sitemapindex").length) {
        const pages: string[] = [];
        for (const child of urls) pages.push(...await discover(child));
        return pages;
      }
      return urls.filter((url) => /^\/(pages|sections)\/[^/]+$/.test(new URL(url).pathname));
    };
    directory.enqueue(await discover(`${ORIGIN}/sitemap.xml`));
  }
  for (const url of directory.pending().slice(0, limit)) {
    try {
      const html = await fetchText(url);
      const [, kind, slug] = new URL(url).pathname.split("/");
      const record = kind === "pages" ? parsePage(slug, html) : parseSection(slug, html);
      directory.complete(url, record);
      log("record_saved", { url });
    } catch (error) {
      directory.fail(url, String(error));
      log("record_failed", { url, error: String(error) });
      if (error instanceof AccessBlocked) throw error;
    }
  }
}

export function importHtml(directory: Directory, path: string): void {
  // Saved pages live under pages/<slug>.html or sections/<slug>.html.
  if (!["pages", "sections"].some((kind) => existsSync(join(path, kind)))) {
    throw new Error("--html-dir needs a pages/ or sections/ directory");
  }
  for (const kind of ["pages", "sections"] as const) {
    if (!existsSync(join(path, kind))) continue;
    const files = readdirSync(join(path, kind)).filter((file) => file.endsWith(".html")).sort();
    for (const file of files) {
      const slug = file.slice(0, -5);
      const url = `${ORIGIN}/${kind}/${slug}`;
      const html = readFileSync(join(path, kind, file), "utf8");
      const record = kind === "pages" ? parsePage(slug, html) : parseSection(slug, html);
      directory.enqueue([url]);
      directory.complete(url, record);
      log("record_saved", { url, input: "saved_html" });
    }
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: {
    db: { type: "string", default: databasePath },
    limit: { type: "string" },
    "html-dir": { type: "string" },
    stats: { type: "boolean" },
    export: { type: "boolean" },
    refresh: { type: "boolean" },
  } });
  const limit = values.limit === undefined ? Infinity : Number(values.limit);
  if (values.limit !== undefined && (!Number.isSafeInteger(limit) || limit <= 0)) throw new Error("--limit must be a positive integer");
  const directory = new Directory(values.db!);
  try {
    directory.seed(JSON.parse(readFileSync(join(DATA_DIR, "pages.json"), "utf8")));
    directory.seed(JSON.parse(readFileSync(join(DATA_DIR, "enrichments.json"), "utf8")).records, true);
    directory.seedSections(JSON.parse(readFileSync(join(DATA_DIR, "sections.json"), "utf8")));
    if (values.stats) console.log(JSON.stringify(directory.stats()));
    else if (values.export) {
      for (const page of directory.pages()) console.log(JSON.stringify(page));
    } else {
      if (values.refresh) directory.db.exec("UPDATE jobs SET status='pending',error=NULL");
      if (values["html-dir"]) importHtml(directory, values["html-dir"]);
      else await collect(directory, limit);
      log("ingestion_finished", directory.stats());
      if (directory.db.prepare("SELECT 1 FROM jobs WHERE status='failed'").get()) process.exitCode = 1;
    }
  } finally { directory.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { log("ingestion_stopped", { error: String(error) }); process.exitCode = 1; });
}
