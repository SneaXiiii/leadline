import { describe, expect, test } from "vitest";
import { detectFileType, extensionOf } from "./file-type.ts";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...Buffer.from(p, "latin1")] : p)));

describe("detectFileType reads the content, not the name", () => {
  test.each([
    ["pdf", bytes("%PDF-1.7\n..."), "application/pdf"],
    ["png", bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), "image/png"],
    ["jpeg", bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]), "image/jpeg"],
    ["gif", bytes("GIF89a...."), "image/gif"],
    ["webp", bytes("RIFF", [1, 0, 0, 0], "WEBPVP8 "), "image/webp"],
    ["wav", bytes("RIFF", [1, 0, 0, 0], "WAVEfmt "), "audio/wav"],
    ["mp3", bytes("ID3", [4, 0, 0, 0]), "audio/mpeg"],
    ["m4a", bytes([0, 0, 0, 0x20], "ftypM4A ", [0, 0]), "audio/mp4"],
    [
      "docx",
      bytes([0x50, 0x4b, 0x03, 0x04], "....[Content_Types].xml....word/document.xml"),
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    ["text", bytes("Called Sara, will ring back.\r\n\tThanks"), "text/plain; charset=utf-8"],
    ["urdu text", new TextEncoder().encode("شکریہ، کل بات کریں گے"), "text/plain; charset=utf-8"],
  ])("%s", (_name, content, type) => {
    expect(detectFileType(content)?.contentType).toBe(type);
  });

  test.each([
    ["a Windows program", bytes("MZ", [0x90, 0, 3, 0, 0, 0, 4, 0])],
    ["a Linux program", bytes([0x7f], "ELF", [2, 1, 1])],
    ["a plain zip", bytes([0x50, 0x4b, 0x03, 0x04], "....notes/readme.txt")],
    ["binary junk", bytes([0, 1, 2, 3, 4, 5, 200, 201])],
    ["empty", bytes()],
  ])("refuses %s", (_name, content) => {
    expect(detectFileType(content)).toBeNull();
  });

  test("extensionOf", () => {
    expect(extensionOf("Quote.final.PDF")).toBe("pdf");
    expect(extensionOf("README")).toBe("");
  });
});
