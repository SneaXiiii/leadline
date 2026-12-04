import { inflateRawSync } from "node:zlib";

// Turns an uploaded transcript (.txt, .vtt, .srt or .docx) into plain text: one line per spoken
// turn, no cue numbers, timestamps or markup. Speaker names in WebVTT voice tags are kept as
// "Name: what they said".

export const TRANSCRIPT_FORMATS = ["txt", "vtt", "srt", "docx"] as const;
export type TranscriptFormat = (typeof TRANSCRIPT_FORMATS)[number];

export class TranscriptReadError extends Error {}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
    }
    if (code.startsWith("#")) return String.fromCodePoint(Number.parseInt(code.slice(1), 10));
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

function utf8(bytes: Uint8Array): string {
  try {
    // TextDecoder drops a leading byte-order mark itself.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new TranscriptReadError("The file isn't readable text (it should be UTF-8).");
  }
}

/** Trims each line, drops empty runs, and keeps paragraphs as single lines. */
function tidy(lines: string[]): string {
  return lines
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const TIMING =
  /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/;

/** Cue text with markup removed; a WebVTT voice tag becomes a "Speaker: " prefix. */
function cueText(text: string): string {
  const voice = /^<v(?:\.[\w.-]+)?\s+([^>]+)>/i.exec(text);
  const body = text
    .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, "") // inline timestamps
    .replace(/<[^>]+>/g, "") // tags: <v>, <c>, <i>, <b>, <u>, <lang>, <ruby>
    .replace(/\{\\[^}]*\}/g, ""); // SubRip/ASS positioning such as {\an8}
  const clean = decodeEntities(body).trim();
  return voice?.[1] && clean ? `${voice[1].trim()}: ${clean}` : clean;
}

function fromVtt(source: string): string {
  const blocks = source.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const lines: string[] = [];
  for (const block of blocks) {
    const rows = block.split("\n");
    const first = rows[0]?.trim() ?? "";
    if (first.startsWith("WEBVTT") || /^(NOTE|STYLE|REGION)\b/.test(first)) continue;
    const timing = rows.findIndex((row) => TIMING.test(row));
    if (timing < 0) continue; // not a cue
    const text = rows
      .slice(timing + 1)
      .map(cueText)
      .filter(Boolean)
      .join(" ");
    if (text) lines.push(text);
  }
  return tidy(lines);
}

function fromSrt(source: string): string {
  const blocks = source.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const lines: string[] = [];
  for (const block of blocks) {
    const rows = block.split("\n");
    const timing = rows.findIndex((row) => TIMING.test(row));
    if (timing < 0) continue;
    const text = rows
      .slice(timing + 1)
      .map(cueText)
      .filter(Boolean)
      .join(" ");
    if (text) lines.push(text);
  }
  return tidy(lines);
}

/** One file out of a zip archive, using the central directory (no streaming, no zip64). */
function readZipEntry(bytes: Uint8Array, wanted: string): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record is in the last 64 KB + 22 bytes.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names = new TextDecoder("utf-8");
  for (let n = 0; n < count && at + 46 <= bytes.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) return null;
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const localOffset = view.getUint32(at + 42, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (name === wanted) {
      if (view.getUint32(localOffset, true) !== 0x04034b50) return null;
      const start =
        localOffset +
        30 +
        view.getUint16(localOffset + 26, true) +
        view.getUint16(localOffset + 28, true);
      const data = bytes.subarray(start, start + compressedSize);
      if (method === 0) return data;
      if (method === 8)
        return new Uint8Array(inflateRawSync(data, { maxOutputLength: 50 * 1024 * 1024 }));
      return null;
    }
    at += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

function fromDocx(bytes: Uint8Array): string {
  let xml: Uint8Array | null;
  try {
    xml = readZipEntry(bytes, "word/document.xml");
  } catch {
    xml = null;
  }
  if (!xml) throw new TranscriptReadError("That .docx file couldn't be read.");
  // Paragraphs become lines; inside one, text runs join up, with tabs and breaks kept.
  const paragraphs = new TextDecoder("utf-8")
    .decode(xml)
    .split(/<\/w:p>/)
    .map((paragraph) =>
      decodeEntities(
        [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:(?:br|cr)\/>/g)]
          .map((m) => m[1] ?? (m[0] === "<w:tab/>" ? "\t" : "\n"))
          .join(""),
      ),
    );
  return tidy(paragraphs.flatMap((p) => p.split("\n")));
}

/** Plain text from an uploaded transcript file. */
export function transcriptText(format: TranscriptFormat, bytes: Uint8Array): string {
  switch (format) {
    case "txt":
      return tidy(utf8(bytes).replace(/\r\n?/g, "\n").split("\n"));
    case "vtt":
      return fromVtt(utf8(bytes));
    case "srt":
      return fromSrt(utf8(bytes));
    case "docx":
      return fromDocx(bytes);
  }
}
