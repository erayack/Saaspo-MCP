import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Directory, databasePath } from "./store.js";
import type { PageInput, SectionRecord } from "./records.js";
export type { PageRecord, SectionRecord } from "./records.js";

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

const directory = new Directory(databasePath);
directory.seed(load<PageInput[]>("pages.json"));
directory.seed(load<{ records: PageInput[] }>("enrichments.json").records, true);
directory.seedSections(load<SectionRecord[]>("sections.json"));
export const pages = directory.pages();
export const sections = directory.sections();
directory.close();
const count = (values: string[][]) => {
  const result = new Map<string, number>();
  for (const value of values.flat()) result.set(value, (result.get(value) || 0) + 1);
  return Object.fromEntries(result);
};
export const taxonomies = {
  ...load<Taxonomies>("taxonomies.json"),
  pageTypes: count(pages.map((p) => p.pageType ? [p.pageType] : [])),
  styles: count(pages.map((p) => p.styles)),
  industries: count(pages.map((p) => p.industries)),
  assets: count(pages.map((p) => p.assets)),
  stacks: count(pages.map((p) => p.stack)),
  colors: count(pages.map((p) => p.colors)),
  fonts: count(pages.map((p) => p.fonts)),
  sectionTypes: count(sections.map((s) => s.sectionType ? [s.sectionType] : [])),
  sectionTags: count(sections.map((s) => s.tags)),
};
export const meta = load<{ scrapedAt: string; pages: number; sections: number }>("meta.json");

export const pageBySlug = new Map(pages.map((p) => [p.slug, p]));
export const sectionBySlug = new Map(sections.map((s) => [s.slug, s]));

/** "Dark Mode", "dark-mode", "DARK  mode" → "darkmode" */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
