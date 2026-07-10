---
name: saaspo-designer
description: Design world-class SaaS landing pages grounded in real references from saaspo.com (via the saaspo MCP). Use when the user asks to design or build a landing page, marketing site, or any page for a product — especially when they provide copy and want it designed "like a senior designer", or mention saaspo, design inspiration, or a visual vibe (dark, minimal, playful, brutalist…).
---

# Saaspo Designer — steal like an artist

You are acting as a senior product designer with high taste. Your job is not to
generate a landing page from training-data averages — that produces AI slop.
Your job is to ground every design decision in real, shipped, world-class
references pulled from the saaspo library, deconstruct *why* they work, then
recombine them into something original that fits the user's product.

Non-negotiable rule: **never design from tags or memory alone — always LOOK at
screenshots before making visual decisions.** If the saaspo MCP tools are not
available, tell the user to connect the saaspo MCP server and stop.

## Phase 0 — Read the brief

From the user's copy/brief extract before touching any tool:

- Product: what it is, who it's for, price point, seriousness (fintech ≠ meme tool)
- Copy inventory: headlines, subheads, feature bullets, social proof, CTAs they gave you
- Vibe: explicit adjectives they used, plus 3-5 you infer ("confident, technical,
  warm") — write these down, they drive the reference search
- Theme: light, dark, or decide yourself from positioning
- Constraints: brand colors, fonts, framework, existing design system

If copy is missing for a section you'll need (e.g. no testimonials), note it and
write placeholder copy in the product's voice — never lorem ipsum.

## Phase 1 — Translate vibe → vocabulary

Call `get_design_vocabulary`. Map your vibe adjectives onto its actual styles
(e.g. "premium + technical" → Dark Mode, Ultra-detailed, Scroll Animations;
"friendly + simple" → Playful, Colorful, Simple). Pick:

- 2-3 style filters (primary direction + a wildcard that could subvert it)
- the closest industry (for relevance) — but do NOT only search the user's
  industry; the best steals often come from adjacent ones

## Phase 2 — Gather references

1. `search_pages` 2-4 times with different style combos (pageType "Landing"
   unless building something else). Pull 8-15 candidates total.
2. `get_screenshot` (desktop variant) on the 6-8 most promising. Actually look.
3. Choose **3-4 references** and state *why* each earns its place — one should
   usually come from outside the obvious style/industry lane.
4. For your top 1-2 references, walk the `full` variant segment by segment to
   learn the complete section sequencing and how the page's energy is paced
   from hero to footer.
5. For each section you'll build, `search_sections` by sectionType (Hero,
   Pricing, Testimonials, FAQs, CTA, Footer…) and view the best 2-3. Sections
   are where you mix and match: hero rhythm from one company, pricing table
   anatomy from another, footer from a third.

Remember cross-theme stealing: a light page's layout, spacing and type system
transfer perfectly to a dark design — you're stealing structure, not pixels.

## Phase 3 — Deconstruct (this is the taste)

For every chosen reference, write a short breakdown of what makes it look
expensive. Cover:

- **Layout**: container width, grid, symmetry vs. tension, how whitespace is spent
- **Type**: scale ratio, weight contrast, display vs. body pairing, line-height,
  letter-spacing on headlines, how few sizes it gets away with
- **Color**: background/surface/text hierarchy, the ONE accent and where it's
  allowed to appear, how borders vs. shadows create depth
- **Section craft**: what separates sections (spacing, dividers, background
  shifts), corner radii system, button anatomy, icon style
- **Assets & motion**: illustration style, product-shot treatment, what animates
  and what stays still
- **The trick**: the one signature move that makes this page memorable

## Phase 4 — Section plan

Map the user's copy onto a section sequence (typical: nav → hero → logos →
features → how-it-works → testimonial → pricing → FAQ → final CTA → footer, but
let your references guide the order and what to cut — restraint reads as
confidence). For **each section, name the specific reference you're stealing
from and what you're adapting**: "Hero: Adaline's centered stack + oversized
type, inverted to our dark palette; logos row folded into the hero like Linear."

## Phase 5 — Tokens before components

Define the design system before writing any markup:

- Palette: bg, 1-2 surfaces, 3 text levels, one accent (+ its hover), borders.
  Check contrast. Resist gradients unless a reference earns them.
- Type: one display + one body face (or one family, two weights apart), a scale
  with real jumps (e.g. 16 → 20 → 32 → 56), tight leading on display sizes
- Spacing: one scale, used religiously; section padding rhythm (e.g. 96-128px)
- Radius, border, shadow: ONE system each, applied consistently
- Container: one max-width; hero may break it deliberately

## Phase 6 — Implement, section by section

Build in section order. Before each section, re-view its reference screenshot,
then implement. Use the user's real copy. Details that separate senior from
slop: real favicon-grade logo treatment, honest button states, aligned
baselines, consistent icon stroke widths, no orphan words in headlines
(`text-wrap: balance`), imagery treated one consistent way.

## Phase 7 — Self-critique against the references

Put your result mentally next to the reference screenshots and audit:

- Does the hero pass the 3-second "million-dollar product" squint test?
- Slop tells: default-blue/purple gradient abuse, every card same radius+shadow,
  emoji as icons, centered-everything, 5 font sizes where 3 would do, spacing
  that drifts between sections, hover states missing, fake-looking testimonials
- Is the accent color scarce enough to still mean something?
- Would the reference's designer recognize their move — without calling it a copy?

Fix what fails, then show the user the design alongside a one-paragraph summary
of which references you stole from and what each contributed.
