import sharp from "sharp";

const ALLOWED_HOST = "cdn.prod.website-files.com";
const MAX_WIDTH = 1000;
/** Segments are cut at ~1.4:1 (h:w) so each stays readable when the client scales it. */
const SEGMENT_ASPECT = 1.4;

export interface ScreenshotResult {
  data: string;
  mimeType: string;
  info: string;
}

export async function fetchScreenshot(url: string, segment = 0): Promise<ScreenshotResult> {
  const host = new URL(url).hostname;
  if (host !== ALLOWED_HOST) {
    throw new Error(`Refusing to fetch from ${host}; only ${ALLOWED_HOST} screenshots are supported.`);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Screenshot fetch failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());

  const img = sharp(buf);
  const { width = 0, height = 0 } = await img.metadata();
  if (!width || !height) throw new Error("Could not read image dimensions.");

  const segmentHeight = Math.round(width * SEGMENT_ASPECT);
  const totalSegments = Math.max(1, Math.ceil(height / segmentHeight));
  const seg = Math.min(Math.max(segment, 0), totalSegments - 1);

  let pipeline = img;
  if (totalSegments > 1) {
    const top = seg * segmentHeight;
    pipeline = pipeline.extract({ left: 0, top, width, height: Math.min(segmentHeight, height - top) });
  }
  if (width > MAX_WIDTH) pipeline = pipeline.resize({ width: MAX_WIDTH });

  const out = await pipeline.jpeg({ quality: 78 }).toBuffer();
  const info =
    totalSegments > 1
      ? `Segment ${seg + 1} of ${totalSegments} (top to bottom) of a ${width}x${height} full-page capture. Request other segments via the "segment" parameter.`
      : `Full image, ${width}x${height}.`;

  return { data: out.toString("base64"), mimeType: "image/jpeg", info };
}
