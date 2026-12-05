import { readZipEntry } from "../files/zip.ts";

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
