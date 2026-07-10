import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export interface PageRecord {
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

export interface SectionRecord {
  slug: string;
  title: string;
  company: string;
  sectionType: string | null;
  tags: string[];
  screenshots: string[];
}

export interface Taxonomies {
  pageTypes: Record<string, number>;
  styles: Record<string, number>;
  industries: Record<string, number>;
  assets: Record<string, number>;
  stacks: Record<string, number>;
  sectionTypes: Record<string, number>;
  sectionTags: Record<string, number>;
}

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

function load<T>(file: string): T {
  return JSON.parse(readFileSync(join(DATA_DIR, file), "utf8")) as T;
}

export const pages = load<PageRecord[]>("pages.json");
export const sections = load<SectionRecord[]>("sections.json");
export const taxonomies = load<Taxonomies>("taxonomies.json");
export const meta = load<{ scrapedAt: string; pages: number; sections: number }>("meta.json");

export const pageBySlug = new Map(pages.map((p) => [p.slug, p]));
export const sectionBySlug = new Map(sections.map((s) => [s.slug, s]));

/** "Dark Mode", "dark-mode", "DARK  mode" → "darkmode" */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
