#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  pages,
  sections,
  taxonomies,
  meta,
  pageBySlug,
  sectionBySlug,
  norm,
  type PageRecord,
  type SectionRecord,
} from "./data.js";
import { fetchScreenshot } from "./images.js";

const server = new McpServer(
  { name: "saaspo", version: "0.1.0" },
  {
    instructions: `Design references from saaspo.com: ${pages.length} pages and ${sections.length} sections. Bundled snapshot captured ${meta.scrapedAt}; local records may be newer. Missing metadata and screenshots remain empty.

Recommended workflow when designing a page:
1. get_design_vocabulary — learn the available styles/industries/section types, translate the user's vibe into filters.
2. search_pages / search_sections — pull 6-12 candidate references (mix 2-3 styles; stealing across themes is encouraged: a light page can inspire a dark one).
3. get_screenshot — actually LOOK at the strongest candidates before deciding. Never design from tags alone.
4. Deconstruct what makes each reference work (type scale, spacing rhythm, color system, layout grid, section order), then mix and match sections from different references into your own design.`,
  }
);

function pageSummary(p: PageRecord) {
  return {
    slug: p.slug,
    title: p.title,
    company: p.company,
    description: p.description,
    pageType: p.pageType,
    styles: p.styles,
    industries: p.industries,
    stack: p.stack,
    domain: p.domain,
    colors: p.colors,
    fonts: p.fonts,
    hasFullPageCapture: !!p.screenshotFullPage,
  };
}

function sectionSummary(s: SectionRecord) {
  return {
    slug: s.slug,
    title: s.title,
    company: s.company,
    sectionType: s.sectionType,
    tags: s.tags,
  };
}

function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 1) }] };
}

const hasAll = (have: string[], want: string[]) =>
  want.every((w) => have.some((h) => norm(h) === norm(w)));
const hasAny = (have: string[], want: string[]) =>
  want.some((w) => have.some((h) => norm(h) === norm(w)));

server.registerTool(
  "get_design_vocabulary",
  {
    title: "Get design vocabulary",
    description:
      "Lists every filter value the library understands — page types, visual styles (e.g. Dark Mode, Bento, Neobrutalism, Gradients, Big Type), industries, asset styles, tech stacks, section types and section tags — with how many examples exist for each. Call this FIRST to translate a design brief or 'vibe' into concrete search filters.",
    inputSchema: {},
  },
  async () => json({ datasetScrapedAt: meta.scrapedAt, ...taxonomies })
);

server.registerTool(
  "search_pages",
  {
    title: "Search pages",
    description:
      "Search page references by style, industry, page type, stack, HEX colors, font families, or free text. styles/assets/colors/fonts require all supplied values; industries require any. Returns paginated summaries. Use get_page_details for full metadata and image URLs.",
    inputSchema: {
      query: z.string().optional().describe("Free text matched against company name, title and product description"),
      pageType: z.string().optional().describe("e.g. 'Landing', 'Pricing', 'About' — see get_design_vocabulary"),
      styles: z.array(z.string()).optional().describe("Visual styles, ALL must match, e.g. ['Dark Mode','Gradients']"),
      industries: z.array(z.string()).optional().describe("Industries, ANY may match, e.g. ['AI','Devtools']"),
      assets: z.array(z.string()).optional().describe("Illustration/asset styles, ALL must match, e.g. ['3D']"),
      stack: z.string().optional().describe("Tech stack, e.g. 'Next.js', 'Webflow', 'Framer'"),
      colors: z.array(z.string().regex(/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i)).optional().describe("Exact HEX values, case-insensitive; #fff and #ffffff are distinct stored values"),
      fonts: z.array(z.string()).optional().describe("Font family names, case-insensitive, e.g. ['Geist Mono']"),
      limit: z.number().int().min(1).max(50).default(12),
      offset: z.number().int().min(0).default(0),
    },
  },
  async ({ query, pageType, styles, industries, assets, stack, colors, fonts, limit, offset }) => {
    const q = query ? norm(query) : null;
    const matches = pages.filter((p) => {
      if (pageType && norm(p.pageType ?? "") !== norm(pageType)) return false;
      if (styles?.length && !hasAll(p.styles, styles)) return false;
      if (industries?.length && !hasAny(p.industries, industries)) return false;
      if (assets?.length && !hasAll(p.assets, assets)) return false;
      if (stack && !p.stack.some((value) => norm(value) === norm(stack))) return false;
      if (colors?.length && !colors.every((value) => p.colors.some((color) => color.toLowerCase() === value.toLowerCase()))) return false;
      if (fonts?.length && !fonts.every((value) => p.fonts.some((font) => font.toLowerCase() === value.toLowerCase()))) return false;
      if (q && !norm(p.company + " " + p.title + " " + p.description).includes(q)) return false;
      return true;
    });
    return json({
      totalMatches: matches.length,
      showing: `${offset}-${Math.min(offset + limit, matches.length)}`,
      results: matches.slice(offset, offset + limit).map(pageSummary),
    });
  }
);

server.registerTool(
  "search_sections",
  {
    title: "Search sections",
    description:
      "Search individual page sections (Hero, Pricing, Testimonials, Footer, FAQs, CTA, Features, How It Works, …) — perfect for mixing and matching: take the hero pattern from one product and the pricing table from another. tags must ALL match.",
    inputSchema: {
      query: z.string().optional().describe("Free text matched against company/title"),
      sectionType: z.string().optional().describe("e.g. 'Hero', 'Pricing', 'Testimonials' — see get_design_vocabulary sectionTypes"),
      tags: z.array(z.string()).optional().describe("Section tags, ALL must match, e.g. ['Logos'] — see sectionTags"),
      limit: z.number().int().min(1).max(50).default(12),
      offset: z.number().int().min(0).default(0),
    },
  },
  async ({ query, sectionType, tags, limit, offset }) => {
    const q = query ? norm(query) : null;
    const matches = sections.filter((s) => {
      if (sectionType && norm(s.sectionType ?? "") !== norm(sectionType)) return false;
      if (tags?.length && !hasAll(s.tags, tags)) return false;
      if (q && !norm(s.company + " " + s.title).includes(q)) return false;
      return true;
    });
    return json({
      totalMatches: matches.length,
      showing: `${offset}-${Math.min(offset + limit, matches.length)}`,
      results: matches.slice(offset, offset + limit).map(sectionSummary),
    });
  }
);

server.registerTool(
  "get_page_details",
  {
    title: "Get page details",
    description:
      "Returns a page's source URL, company domain, tags, exact HEX colors, font families, logo URL, dates, missingFields, and original screenshot URLs. Unknown fields stay null or empty. Section associations use company-name matching and are not verified ownership links.",
    inputSchema: { slug: z.string().describe("Page slug from search_pages, e.g. 'adaline-landing-page'") },
  },
  async ({ slug }) => {
    const p = pageBySlug.get(slug);
    if (!p) return json({ error: `No page '${slug}'. Use search_pages to find valid slugs.` });
    const companySections = sections.filter((s) => norm(s.company) === norm(p.company)).map(sectionSummary);
    return json({
      ...p,
      screenshots: {
        desktop: p.screenshotDesktop ? { variant: "desktop" } : null,
        mobile: p.screenshotMobile ? { variant: "mobile" } : null,
        fullPage: p.screenshotFullPage
          ? { variant: "full", note: "Tall full-page capture; fetched in segments" }
          : null,
        ogImage: p.ogImage ? { variant: "og" } : null,
      },
      companySections,
      hint: "Use get_screenshot with this slug to view it.",
    });
  }
);

server.registerTool(
  "get_random_pages",
  {
    title: "Get random pages",
    description:
      "Random pages from the library — useful for divergent exploration when the brief is open-ended, or to escape a local maximum of taste.",
    inputSchema: {
      count: z.number().int().min(1).max(20).default(6),
      pageType: z.string().optional().describe("Optionally constrain, e.g. 'Landing'"),
    },
  },
  async ({ count, pageType }) => {
    const pool = pageType ? pages.filter((p) => norm(p.pageType ?? "") === norm(pageType)) : pages;
    const picks = [...pool].sort(() => Math.random() - 0.5).slice(0, count);
    return json({ results: picks.map(pageSummary) });
  }
);

server.registerTool(
  "get_screenshot",
  {
    title: "Get screenshot",
    description:
      "Fetches a stored screenshot URL and returns the image. Choose desktop, mobile, full, or og; tall images arrive in vertical segments. Older bundled records retain upstream variant labels, which were not independently verified. Section slugs return section captures.",
    inputSchema: {
      slug: z.string().describe("A page slug or a section slug"),
      variant: z.enum(["desktop", "mobile", "full", "og"]).default("desktop").describe("Pages only; ignored for sections"),
      segment: z.number().int().min(0).default(0).describe("For tall captures: which vertical segment (0 = top)"),
      index: z.number().int().min(0).default(0).describe("Sections only: which capture (some have desktop + mobile)"),
    },
  },
  async ({ slug, variant, segment, index }) => {
    let url: string | null = null;
    let label = slug;
    const page = pageBySlug.get(slug);
    const section = sectionBySlug.get(slug);
    if (page) {
      url =
        variant === "full" ? page.screenshotFullPage : variant === "mobile" ? page.screenshotMobile : variant === "og" ? page.ogImage : page.screenshotDesktop;
      label = `${page.title} (${variant})`;
      if (!url)
        return json({ error: `No '${variant}' capture for ${slug}. Available: ${["desktop", "mobile", "full", "og"].filter((v) => (v === "full" ? page.screenshotFullPage : v === "mobile" ? page.screenshotMobile : v === "og" ? page.ogImage : page.screenshotDesktop)).join(", ")}` });
    } else if (section) {
      url = section.screenshots[Math.min(index, section.screenshots.length - 1)] ?? null;
      label = section.title;
      if (!url) return json({ error: `No capture stored for section ${slug}.` });
    } else {
      return json({ error: `Unknown slug '${slug}'. Use search_pages or search_sections first.` });
    }

    const shot = await fetchScreenshot(url, segment);
    return {
      content: [
        { type: "text" as const, text: `${label} — ${shot.info}` },
        { type: "image" as const, data: shot.data, mimeType: shot.mimeType },
      ],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
