// What a file really is, read from its first bytes. The browser's claimed type and the file's
// name are never trusted on their own: a renamed program is still a program.

export interface DetectedType {
  /** The MIME type to store and serve the file as. */
  contentType: string;
  /** File-name extensions this content may have. */
  extensions: readonly string[];
  label: string;
}

const T = {
  pdf: { contentType: "application/pdf", extensions: ["pdf"], label: "PDF" },
  png: { contentType: "image/png", extensions: ["png"], label: "PNG image" },
  jpeg: { contentType: "image/jpeg", extensions: ["jpg", "jpeg"], label: "JPEG image" },
  gif: { contentType: "image/gif", extensions: ["gif"], label: "GIF image" },
  webp: { contentType: "image/webp", extensions: ["webp"], label: "WebP image" },
  docx: {
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extensions: ["docx"],
    label: "Word document",
  },
  xlsx: {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extensions: ["xlsx"],
    label: "Excel workbook",
  },
  pptx: {
    contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extensions: ["pptx"],
    label: "PowerPoint presentation",
  },
  mp3: { contentType: "audio/mpeg", extensions: ["mp3"], label: "MP3 audio" },
  wav: { contentType: "audio/wav", extensions: ["wav"], label: "WAV audio" },
  ogg: { contentType: "audio/ogg", extensions: ["ogg", "oga", "opus"], label: "Ogg audio" },
  m4a: { contentType: "audio/mp4", extensions: ["m4a"], label: "M4A audio" },
  text: {
    contentType: "text/plain; charset=utf-8",
    extensions: ["txt", "csv", "vtt", "srt", "log", "md"],
    label: "text",
  },
} satisfies Record<string, DetectedType>;

/** The files people can attach, for messages and the file picker's `accept`. */
export const ACCEPTED_EXTENSIONS = [
  ...new Set(Object.values(T).flatMap((t) => [...t.extensions])),
].sort();

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const startsWith = (bytes: Uint8Array, signature: readonly number[], at = 0) =>
  signature.every((byte, i) => bytes[at + i] === byte);

/** Text that's valid UTF-8 with no control characters except tab, newline and carriage return. */
function isPlainText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  // eslint-disable-next-line no-control-regex -- looking for control characters is the point
  return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text);
}

/** An Office Open XML file is a zip whose parts are named for the application. */
function officeKind(bytes: Uint8Array): DetectedType | null {
  if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return null;
  // Part names sit in plain text in the zip's local and central headers.
  const names = new TextDecoder("latin1").decode(bytes);
  if (!names.includes("[Content_Types].xml")) return null;
  if (names.includes("word/document.xml")) return T.docx;
  if (names.includes("xl/workbook.xml")) return T.xlsx;
  if (names.includes("ppt/presentation.xml")) return T.pptx;
  return null;
}

/** The file's real type if it's one people may attach, else null. */
export function detectFileType(bytes: Uint8Array): DetectedType | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return T.pdf; // %PDF-
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return T.png;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return T.jpeg;
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") return T.gif;
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return T.webp;
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return T.wav;
  if (ascii(bytes, 0, 4) === "OggS") return T.ogg;
  if (ascii(bytes, 0, 3) === "ID3") return T.mp3;
  if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0 && bytes.length > 3) return T.mp3;
  if (
    ascii(bytes, 4, 4) === "ftyp" &&
    ["M4A ", "M4B ", "mp42", "isom"].includes(ascii(bytes, 8, 4))
  ) {
    return T.m4a;
  }
  const office = officeKind(bytes);
  if (office) return office;
  if (isPlainText(bytes)) return T.text;
  return null;
}

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}
