import * as cheerio from "cheerio";
import { normalizePage, type PageInput, type PageRecord, type SectionRecord } from "./records.js";

function absoluteUrl(value: string | undefined, sourceUrl: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, sourceUrl);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return /^https?:\/\//i.test(value) ? value : url.href;
  } catch { return null; }
}

function date(value: string): string | null {
  const text = value.trim();
  const local = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  const iso = local ? `${local[3]}-${local[2]}-${local[1]}` : text;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(iso)) return null;
  const parsed = new Date(iso);
  const calendar = new Date(iso.slice(0, 10));
  if (!Number.isFinite(parsed.getTime()) || !Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== iso.slice(0, 10)) return null;
  return iso;
}

function fonts(value: string): string[] {
  const result: string[] = [];
  let family = "", quote = "";
  for (const char of value + ",") {
    if ((char === '"' || char === "'") && (!quote || quote === char)) quote = quote ? "" : char;
    else if (char === "," && !quote) {
      if (family.trim()) result.push(family.trim());
      family = "";
    } else family += char;
  }
  return result;
}

/** Read only this reference's metadata, never global CSS, sponsors, or related cards. */
export function parsePage(slug: string, html: string): PageRecord {
  const sourceUrl = `https://saaspo.com/pages/${slug}`;
  const $ = cheerio.load(html);
  const rows = new Map<string, ReturnType<typeof $>>();
  $(".meta-grid_row").each((_, row) => {
    const key = $(row).find(".meta-grid_first-col").text().trim().toLowerCase();
    rows.set(key, $(row).find(".meta-grid_second-col"));
  });
  const text = (key: string) => {
    const value = rows.get(key)?.clone();
    value?.find("button,script,style").remove();
    return value?.text().trim() || "";
  };
  const pick = (key: string) => rows.get(key)?.find("a").map((_, a) => $(a).text().trim()).get().filter(Boolean) || [];
  const title = $("h1").first().text().trim();
  const pageType = pick("page type")[0] || text("page type");
  if (!title || !pageType) throw new Error("Not a SaaSpo page reference: missing title or page type");
  const suffix = pageType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const company = title.replace(new RegExp(`\\s+${suffix}\\s+Page.*$`, "i"), "");
  const websiteHref = $("a").filter((_, a) => $(a).text().trim() === "Visit website").first().attr("href");
  const websiteUrl = absoluteUrl(websiteHref, sourceUrl);
  const labelByTab = new Map<string, string>();
  $(".w-tab-menu [data-w-tab]").each((_, tab) => {
    labelByTab.set($(tab).attr("data-w-tab")!, $(tab).text().trim().toLowerCase());
  });
  const screenshots: PageInput = { slug };
  $("a.website-grid_item-link.w--current").each((_, link) => {
    const tab = $(link).closest(".w-tab-pane").attr("data-w-tab") || "";
    const label = labelByTab.get(tab) || tab.toLowerCase();
    const image = $(link).find("img.website-grid_image").not(".w-condition-invisible").first();
    const src = absoluteUrl(image.attr("src") || image.attr("data-src"), sourceUrl);
    if (/mobile/.test(label)) screenshots.screenshotMobile = src;
    else if (/full/.test(label)) screenshots.screenshotFullPage = src;
    else if (/desktop/.test(label)) screenshots.screenshotDesktop = src;
    else if (/og|open graph/.test(label)) screenshots.ogImage = src;
  });
  const logo = $("img[alt]").filter((_, image) =>
    !$(image).closest("a.website-grid_item-link:not(.w--current)").length &&
    $(image).attr("alt")?.toLowerCase() === `${company} logo`.toLowerCase()).first();
  const colors: string[] = [];
  const colorRow = rows.get("colors");
  if (colorRow) {
    const values = [colorRow.text()];
    colorRow.find("*").addBack().each((_, element) => {
      for (const attr of ["data-color", "data-hex", "title", "style"]) values.push($(element).attr(attr) || "");
    });
    for (const value of values) colors.push(...value.match(/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\da-f])/gi) || []);
  }
  const rowDate = (key: string) => date(rows.get(key)?.find("time[datetime]").attr("datetime") || text(key));
  return normalizePage({
    ...screenshots,
    slug, title, company, websiteUrl, pageType,
    description: $("h1").first().nextAll(".text-size-small").first().text().trim(),
    iconUrl: absoluteUrl(logo.attr("src") || logo.attr("data-src"), sourceUrl),
    industries: pick("industry"), styles: pick("style"), stack: pick("stack"), assets: pick("assets"),
    colors, fonts: fonts(text("fonts")), dateAdded: rowDate("date added"),
    publishedAt: date($("meta[property='article:published_time']").attr("content") || "") || rowDate("published at"),
    lastUpdated: date($("meta[property='article:modified_time']").attr("content") || "") || rowDate("last updated"),
    otherPages: $(".page-picker_component a[href^='/pages/']").map((_, a) => $(a).attr("href")!.slice(7))
      .get().filter((other) => other && other !== slug),
  });
}

export function parseSection(slug: string, html: string): SectionRecord {
  const $ = cheerio.load(html);
  const title = $("h1").first().text().trim();
  const typeRow = $(".meta-grid_row").filter((_, row) => $(row).find(".meta-grid_first-col").text().trim().toLowerCase() === "type");
  const sectionType = typeRow.find(".meta-grid_second-col").text().trim();
  if (!title || !sectionType) throw new Error("Not a SaaSpo section reference: missing title or type");
  const screenshots = $("div.website-grid_item-link img.website-grid_image").not(".w-condition-invisible")
    .map((_, image) => absoluteUrl($(image).attr("src") || $(image).attr("data-src"), `https://saaspo.com/sections/${slug}`)).get();
  return {
    slug, title, sectionType,
    company: title.replace(/\s+\S+\s+Section.*$/i, "").trim(),
    tags: [...new Set($("a[href^='/sections?tags=']").map((_, a) => $(a).text().trim()).get().filter(Boolean))],
    screenshots: [...new Set(screenshots)],
  };
}
