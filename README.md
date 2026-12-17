# saaspo-mcp

An unofficial MCP server for a local SaaSpo design-reference directory. This checkout adds normalized SQLite storage, resumable collection, and metadata missing from the upstream extractor. It is not SaaSpo's official MCP or a live SaaSpo API.

The bundled third-party snapshot contains **3,088 pages and 733 sections captured July 10, 2026**. Five cached SaaSpo references supply additional metadata, including three newer page versions, for **3,091 pages total**. This is a partial enrichment, not a current full-library export.

## Why

Coding agents produce visually average pages when they design from training data alone. Great designers steal like artists: they study world-class work, break down what makes it work, and recombine it. This server gives your agent that reference library, and the skill gives it the workflow — give the agent your copy, tell it the vibe, and it grounds every visual decision in real shipped designs instead of hallucinating.

## Tools

| Tool | What it does |
| --- | --- |
| `get_design_vocabulary` | All searchable styles (Dark Mode, Bento, Neobrutalism…), industries, page types, section types, stacks — with example counts. Translates a "vibe" into filters. |
| `search_pages` | Paginated search by style, industry, page type, stack, exact HEX colors, font families, and free text. |
| `search_sections` | Search individual sections (Hero, Pricing, Testimonials, Footer…) for mix-and-match stealing. |
| `get_page_details` | Full record including source URL, domain, colors, fonts, logo URL, dates, missing fields, screenshot variants, and related references. |
| `get_screenshot` | Returns the actual screenshot as an image the agent can look at. Tall full-page captures are served in readable vertical segments. |
| `get_random_pages` | Random references for divergent exploration. |

## Install

Requires **Node.js 22.13+** for built-in SQLite. From this checkout:

```bash
npm ci
npm run build
claude mcp add saaspo -- node /absolute/path/to/Saaspo-MCP/dist/index.js
```

Or configure another MCP client to run the built server. The published `npx saaspo-mcp` package is upstream and does **not** include these changes.

```json
{
  "mcpServers": {
    "saaspo": {
      "command": "node",
      "args": ["/absolute/path/to/Saaspo-MCP/dist/index.js"],
      "env": { "SAASPO_DB": "/absolute/path/to/directory.sqlite" }
    }
  }
}
```

The default database is `~/.local/share/saaspo-mcp/directory.sqlite`. Use a new database for this checkout; its schema differs from the earlier Python directory prototype. Startup seeds the original snapshot only when a reference is absent. Curated enrichment fills empty fields or adds new references, never overwriting populated local values. MCP searches an in-memory view of SQLite loaded at startup; restart the MCP process after importing or collecting new data.

Run the offline checks:

```bash
npm test
```

## The skill

`skills/saaspo-designer/SKILL.md` encodes the senior-designer workflow (brief → vocabulary → references → deconstruction → section plan → design tokens → implementation → self-critique). Install it for Claude Code:

```bash
mkdir -p ~/.claude/skills/saaspo-designer
curl -fsSL -o ~/.claude/skills/saaspo-designer/SKILL.md \
  https://raw.githubusercontent.com/doziben/Saaspo-MCP/main/skills/saaspo-designer/SKILL.md
```

Then just give the agent your copy: *"Design a landing page for my product with this copy — dark, technical, premium vibe."* The skill triggers, pulls references through the MCP, and designs from them.

## Dataset

The original JSON snapshot under `data/` remains unchanged. `data/enrichments.json` separately records source URLs, observed values, original date/font text, and the limitations of cached text retrieval. It adds Cal.com Landing V4, Rayon Landing V2, and Baseten Landing V2, with fonts and dates, plus dates for 0cred Landing and 11x About. Both the MCP server and CLI apply these additions automatically, including to existing databases. Fonts remain populated on only three pages and dates on five; the supplement contains no HEX values or logo URLs. These font values are not copied to other versions from the same company.

SQLite stores companies by normalized domain, keeps separate page/version records by source URL, and indexes page types, metadata values, and their associations. Company normalization lowercases IDNA hostnames and removes a leading `www.` and trailing dot. Other subdomains remain distinct. Sections retain their supplied company labels; they are not linked to companies by guessed domains.

Page records add `id`, `name` (with legacy `company` retained), `domain`, `sourceUrl`, `iconUrl`, `screenshotUrl`, `colors`, `fonts`, `dateAdded`, `publishedAt`, `lastUpdated`, `screenshotMobile`, and `missingFields`. **`stack` is now an array**; old bundled string values are converted on import. Existing tags, screenshot URLs, OG images, and sibling-page slugs are retained.

- HEX values come only from the reference's Colors row: literal text, data attributes, titles, and inline styles. Exact spelling is retained; global CSS, RGB-only/computed colors, and screenshot sampling are not used.
- Font families come only from the Fonts row, including quoted families containing commas. Logo URLs require an image explicitly labeled with the company name and `logo`.
- Source `Date Added` values use DD/MM/YYYY and are validated before conversion to ISO 8601. Publication and update dates require explicit metadata or labeled rows. A collection timestamp never substitutes for a source date.
- Unknown values remain null or empty and appear in `missingFields`. Relative image URLs are resolved against the reference URL; absolute URLs and their query strings remain unchanged.
- New screenshots are labeled from the visible Desktop/Mobile/Full/OG tab names. Older snapshot `screenshotFullPage` values retain the upstream label; they have not been independently verified and may represent the Mobile tab.

Inspect or export the database without network access:

```bash
npm run --silent scrape -- --stats
npm run --silent scrape -- --export > export.jsonl
```

Import saved HTML without contacting SaaSpo. Place reference files under `saved/pages/<slug>.html` and/or `saved/sections/<slug>.html`:

```bash
npm run scrape -- --html-dir /path/to/saved
```

When you have permission and access for collection, the collector uses the public `saaspo.com` sitemap, supports sitemap indexes, respects robots rules and crawl delays, and fetches sequentially at no more than one request per second:

```bash
npm run scrape -- --limit 20
```

Rerun to resume unfinished jobs. `--refresh` marks previously discovered jobs pending again. New sitemap URLs are discovered when no unfinished jobs remain. `--limit` limits record attempts in a run, not total discovery. `--db /path/to/directory.sqlite` selects another database for any command. Do not run concurrent collectors against the same job queue.

Each record and completed checkpoint commit in one transaction. Failures retain saved records and stay retryable; the collector never replaces the bundled JSON with a partial crawl. HTTP 401/403/429, robots exclusions, and recognized security challenges stop the run immediately. Redirects and alternate-origin bypasses are not followed. JSON event logs go to stderr and can be redirected to a log file. `--stats` reports page/company/section totals and job counts/attempts by state; per-job errors are retained in SQLite. Collection commands exit nonzero on errors; a deliberate `--limit` stop can leave pending jobs without being an error.

Screenshots are not bundled or bulk-downloaded. `get_screenshot` still fetches stored Webflow CDN URLs on demand. This fork adds no HTTP API, authentication, or deployment. Back up an active database using SQLite's backup API, rather than copying its main file without the WAL.

## How it works

The extractor uses the upstream Webflow metadata-grid selectors. The tests use synthetic HTML based on those selectors, exercise checkpoint rollback and resume, and call the built server through a real MCP stdio client. They do not validate the blocked live site's current HTML or image availability. Upstream dependency-audit findings remain unresolved; run `npm audit` before deploying.

The MIT license covers the software; it does not establish reuse rights for third-party screenshots, designs, logos, or SaaSpo's metadata. Collection still depends on the permissions and access available to you.

This project is not affiliated with or endorsed by saaspo. If you find the library useful, [submit your sites](https://saaspo.com/submit) and support them.
