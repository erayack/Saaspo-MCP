import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { writeFileSync } from "node:fs";

const transport = new StdioClientTransport({
  command: "node",
  args: ["dist/index.js"],
});
const client = new Client({ name: "test", version: "0.0.1" });
await client.connect(transport);

const tools = await client.listTools();
console.log("TOOLS:", tools.tools.map((t) => t.name).join(", "));

const vocab = await client.callTool({ name: "get_design_vocabulary", arguments: {} });
console.log("VOCAB:", vocab.content[0].text.slice(0, 400));

const search = await client.callTool({
  name: "search_pages",
  arguments: { pageType: "Landing", limit: 3 },
});
console.log("SEARCH:", search.content[0].text.slice(0, 600));

const details = await client.callTool({
  name: "get_page_details",
  arguments: { slug: "11x-landing-page" },
});
console.log("DETAILS:", details.content[0].text.slice(0, 500));

const shot = await client.callTool({
  name: "get_screenshot",
  arguments: { slug: "11x-landing-page", variant: "desktop" },
});
const img = shot.content.find((c) => c.type === "image");
console.log("SHOT text:", shot.content.find((c) => c.type === "text")?.text);
console.log("SHOT image bytes(base64):", img ? img.data.length : "NONE", img?.mimeType);
writeFileSync("/tmp/shot-desktop.jpg", Buffer.from(img.data, "base64"));

const full = await client.callTool({
  name: "get_screenshot",
  arguments: { slug: "11x-landing-page", variant: "full", segment: 2 },
});
const fimg = full.content.find((c) => c.type === "image");
console.log("FULL seg2 text:", full.content.find((c) => c.type === "text")?.text);
writeFileSync("/tmp/shot-full-seg2.jpg", Buffer.from(fimg.data, "base64"));

const sec = await client.callTool({
  name: "get_screenshot",
  arguments: { slug: "11x-hero-section" },
});
console.log("SECTION text:", sec.content.find((c) => c.type === "text")?.text);

await client.close();
