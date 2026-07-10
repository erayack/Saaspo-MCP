/**
 * Scrapes saaspo.com (via its Cloudflare-free saaspo.webflow.io origin) into
 * the JSON dataset bundled with the MCP server.
 *
 * Usage: npm run scrape            (full crawl, ~3800 pages, a few minutes)
 *        npm run scrape -- --limit 20   (smoke test)
 */
import * as cheerio from "cheerio";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ORIGIN = "https://saaspo.webflow.io";
const SITEMAP = "https://saaspo.com/sitemap.xml";
const CONCURRENCY = 8;
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

const limitArg = process.argv.indexOf("--limit");
const LIMIT = limitArg > -1 ? parseInt(process.argv[limitArg + 1], 10) : Infinity;

interface PageRecord {
  slug: string;
  title: string;
  company: string;
  description: string;
  websiteUrl: string | null;
  pageType: string | null;
  industries: string[];
  styles: string[];
  assets: string[];
  stack: string | null;
  screenshotDesktop: string | null;
  screenshotFullPage: string | null;
  ogImage: string | null;
  otherPages: string[];
}

interface SectionRecord {
  slug: string;
  title: string;
  company: string;
  sectionType: string | null;
  tags: string[];
  screenshots: string[];
}

async function fetchHtml(path: string, attempt = 1): Promise<string | null> {
  try {
    const res = await fetch(ORIGIN + path, {
      headers: { "User-Agent": "saaspo-mcp-scraper/0.1 (design inspiration MCP)" },
    });
    if (res.status === 429 && attempt <= 3) {
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      return fetchHtml(path, attempt + 1);
    }
    if (!res.ok) return null;
    return await res.text();
  } catch {
    if (attempt <= 3) {
      await new Promise((r) => setTimeout(r, 1000 * attempt));
      return fetchHtml(path, attempt + 1);
    }
    return null;
  }
}

function metaGrid($: cheerio.CheerioAPI): Map<string, { slug: string; label: string }[]> {
  const grid = new Map<string, { slug: string; label: string }[]>();
  $(".meta-grid_row").each((_, row) => {
    const label = $(row).find(".meta-grid_first-col").text().trim().toLowerCase();
    const values: { slug: string; label: string }[] = [];
    $(row)
      .find(".meta-grid_second-col a")
      .each((_, a) => {
        const href = $(a).attr("href") ?? "";
        values.push({ slug: href, label: $(a).text().trim() });
      });
    if (label) grid.set(label, values);
  });
  return grid;
}

function cleanUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    u.searchParams.delete("ref");
    const s = u.toString();
    return s.endsWith("?") ? s.slice(0, -1) : s;
  } catch {
    return null;
  }
}

function parsePage(slug: string, html: string): PageRecord {
  const $ = cheerio.load(html);
  const title = $("h1").first().text().trim();
  const description = $("h1").first().nextAll(".text-size-small").first().text().trim();
  const websiteUrl = cleanUrl(
    $("a")
      .filter((_, a) => $(a).text().trim() === "Visit website")
      .first()
      .attr("href")
  );
  const grid = metaGrid($);
  const pick = (key: string) => grid.get(key)?.map((v) => v.label) ?? [];

  // The current page's own item holds the screenshot tabs (Desktop / Mobile / OG)
  const current = $("a.website-grid_item-link.w--current");
  let screenshotDesktop: string | null = null;
  let screenshotFullPage: string | null = null;
  let ogImage: string | null = null;
  current.each((_, el) => {
    const pane = $(el).closest(".w-tab-pane");
    const tab = pane.attr("data-w-tab") ?? "";
    const img = $(el).find("img.website-grid_image").not(".w-condition-invisible").first();
    const src = img.attr("src") ?? $(el).find("img.website-grid_image").first().attr("src");
    if (!src) return;
    if (tab === "Tab 1") screenshotDesktop = src;
    else if (tab === "Tab 2") screenshotFullPage = src;
    else if (tab === "Tab 3") ogImage = src;
  });

  // Sibling pages of the same company (the page-picker dropdown)
  const otherPages = new Set<string>();
  $(".page-picker_component a[href^='/pages/']").each((_, a) => {
    const href = ($(a).attr("href") ?? "").replace("/pages/", "");
    if (href && href !== slug) otherPages.add(href);
  });

  const company = $(".w--current .item_url").first().text().trim().replace(/\/$/, "") ||
    title.replace(/\s+(Landing|Pricing|Product|About|Blog|Customers|Careers|Contact|Changelog|Docs|Home|404|Login|Sign ?Up|Enterprise|Integrations|Features|Security|Community|Templates|Resources|Solutions|Compare|Demo|FAQs?|Help|How it works|Story|Team|Terms|Privacy)\s+Page.*$/i, "");

  return {
    slug,
    title,
    company,
    description,
    websiteUrl,
    pageType: grid.get("page type")?.[0]?.label ?? null,
    industries: pick("industry"),
    styles: pick("style"),
    assets: pick("assets"),
    stack: grid.get("stack")?.[0]?.label ?? null,
    screenshotDesktop,
    screenshotFullPage,
    ogImage,
    otherPages: [...otherPages],
  };
}

function parseSection(slug: string, html: string): SectionRecord {
  const $ = cheerio.load(html);
  const title = $("h1").first().text().trim();
  const grid = metaGrid($);

  const tags: string[] = [];
  $("a[href^='/sections?tags=']").each((_, a) => {
    const t = $(a).text().trim();
    if (t) tags.push(t);
  });

  // Current section's screenshots live in non-anchor grid items (related ones are <a href>)
  const screenshots: string[] = [];
  $("div.website-grid_item-link img.website-grid_image").each((_, img) => {
    const src = $(img).attr("src");
    if (src && !$(img).hasClass("w-condition-invisible")) screenshots.push(src);
  });

  return {
    slug,
    title,
    company: title.replace(/\s+\S+\s+Section.*$/i, "").trim() || title,
    sectionType: grid.get("type")?.[0]?.label ?? null,
    tags,
    screenshots,
  };
}

async function pool<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
      done++;
      if (done % 100 === 0) console.log(`  ${done}/${items.length}`);
    }
  }
  await Promise.all(Array.from({ length: size }, worker));
  return results;
}

async function main() {
  console.log("Fetching sitemap…");
  const xml = await (await fetch(SITEMAP)).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const pageSlugs = urls
    .filter((u) => u.includes("/pages/"))
    .map((u) => u.split("/pages/")[1])
    .slice(0, LIMIT);
  const sectionSlugs = urls
    .filter((u) => u.includes("/sections/"))
    .map((u) => u.split("/sections/")[1])
    .slice(0, LIMIT);
  console.log(`${pageSlugs.length} pages, ${sectionSlugs.length} sections`);

  console.log("Scraping pages…");
  const pages = (
    await pool(pageSlugs, CONCURRENCY, async (slug) => {
      const html = await fetchHtml(`/pages/${slug}`);
      return html ? parsePage(slug, html) : null;
    })
  ).filter((p): p is PageRecord => p !== null);

  console.log("Scraping sections…");
  const sections = (
    await pool(sectionSlugs, CONCURRENCY, async (slug) => {
      const html = await fetchHtml(`/sections/${slug}`);
      return html ? parseSection(slug, html) : null;
    })
  ).filter((s): s is SectionRecord => s !== null);

  const count = (vals: (string | null)[][]) => {
    const m = new Map<string, number>();
    for (const arr of vals) for (const v of arr) if (v) m.set(v, (m.get(v) ?? 0) + 1);
    return Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]));
  };

  const taxonomies = {
    pageTypes: count(pages.map((p) => [p.pageType])),
    styles: count(pages.map((p) => p.styles)),
    industries: count(pages.map((p) => p.industries)),
    assets: count(pages.map((p) => p.assets)),
    stacks: count(pages.map((p) => [p.stack])),
    sectionTypes: count(sections.map((s) => [s.sectionType])),
    sectionTags: count(sections.map((s) => s.tags)),
  };

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, "pages.json"), JSON.stringify(pages));
  writeFileSync(join(OUT_DIR, "sections.json"), JSON.stringify(sections));
  writeFileSync(join(OUT_DIR, "taxonomies.json"), JSON.stringify(taxonomies, null, 2));
  writeFileSync(
    join(OUT_DIR, "meta.json"),
    JSON.stringify({ scrapedAt: new Date().toISOString(), pages: pages.length, sections: sections.length }, null, 2)
  );
  console.log(`Done. ${pages.length} pages, ${sections.length} sections → ${OUT_DIR}`);
}

main();
