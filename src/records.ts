import { createHash } from "node:crypto";

export interface SectionRecord {
  slug: string;
  title: string;
  company: string;
  sectionType: string | null;
  tags: string[];
  screenshots: string[];
}

export interface PageRecord {
  id: string;
  slug: string;
  name: string;
  company: string;
  title: string;
  description: string;
  domain: string | null;
  websiteUrl: string | null;
  sourceUrl: string;
  iconUrl: string | null;
  screenshotUrl: string | null;
  pageType: string | null;
  industries: string[];
  styles: string[];
  assets: string[];
  stack: string[];
  colors: string[];
  fonts: string[];
  dateAdded: string | null;
  publishedAt: string | null;
  lastUpdated: string | null;
  screenshotDesktop: string | null;
  screenshotMobile: string | null;
  screenshotFullPage: string | null;
  ogImage: string | null;
  otherPages: string[];
  missingFields: string[];
}

export type PageInput = Partial<Omit<PageRecord, "stack">> & {
  slug: string;
  stack?: string | string[] | null;
};

export const listFields = ["industries", "styles", "assets", "stack", "colors", "fonts", "otherPages"] as const;

export function normalizeDomain(value: string): string {
  const url = new URL(value.includes("://") ? value : `https://${value}`);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Expected an HTTP(S) company URL without credentials");
  }
  return url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}

export function normalizePage(input: PageInput): PageRecord {
  const sourceUrl = input.sourceUrl || `https://saaspo.com/pages/${input.slug}`;
  const inferredDomain = input.websiteUrl ? normalizeDomain(input.websiteUrl) : null;
  const domain = input.domain ? normalizeDomain(input.domain) : inferredDomain;
  if (domain && inferredDomain && domain !== inferredDomain) throw new Error("Domain and website URL disagree");
  const record: PageRecord = {
    id: createHash("sha256").update(sourceUrl).digest("hex"),
    slug: input.slug,
    name: input.name || input.company || "",
    company: input.company || input.name || "",
    title: input.title || "",
    description: input.description || "",
    domain,
    websiteUrl: input.websiteUrl || null,
    sourceUrl,
    iconUrl: input.iconUrl || null,
    screenshotUrl: input.screenshotUrl || input.screenshotDesktop || input.screenshotFullPage || null,
    pageType: input.pageType || null,
    industries: [], styles: [], assets: [], stack: [], colors: [], fonts: [], otherPages: [],
    dateAdded: input.dateAdded || null,
    publishedAt: input.publishedAt || null,
    lastUpdated: input.lastUpdated || null,
    screenshotDesktop: input.screenshotDesktop || null,
    screenshotMobile: input.screenshotMobile || null,
    screenshotFullPage: input.screenshotFullPage || null,
    ogImage: input.ogImage || null,
    missingFields: [],
  };
  for (const field of listFields) {
    const value = input[field];
    const values = field === "stack" && typeof value === "string" ? [value] : value || [];
    if (!Array.isArray(values) || values.some((v) => typeof v !== "string")) throw new Error(`Invalid ${field}`);
    record[field] = [...new Set(values.filter((v) => v.trim()))];
  }
  if (record.colors.some((color) => !/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(color))) {
    throw new Error("Colors must be exact CSS HEX values");
  }
  const fields = ["name", "title", "description", "domain", "websiteUrl", "sourceUrl", "iconUrl",
    "screenshotUrl", "pageType", "industries", "styles", "stack", "assets", "colors", "fonts",
    "dateAdded", "publishedAt", "lastUpdated"] as const;
  record.missingFields = fields.filter((key) => Array.isArray(record[key]) ? !record[key].length : !record[key]);
  return record;
}
