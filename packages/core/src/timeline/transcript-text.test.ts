import { makeDocx } from "@leadline/testing";
import { describe, expect, test } from "vitest";
import { transcriptText } from "./transcript-text.ts";

const encode = (text: string) => new TextEncoder().encode(text);

describe("transcriptText", () => {
  test("WebVTT: cues become lines; headers, notes, timings and tags go", () => {
    const vtt = [
      "WEBVTT - call with Sara",
      "",
      "NOTE recorded on the office line",
      "",
      "1",
      "00:00:01.000 --> 00:00:04.200 align:start",
      "<v Sara Khan>Hello, is this about the <b>quote</b>?",
      "",
      "00:00:04.500 --> 00:00:09.000",
      "<v.agent Omar>Yes &amp; the delivery <00:00:06.000>dates.",
      "",
      "cue-3",
      "00:01:10.000 --> 00:01:12.000",
      "Okay, send it",
      "over WhatsApp.",
      "",
    ].join("\r\n");
    expect(transcriptText("vtt", encode(vtt))).toBe(
      [
        "Sara Khan: Hello, is this about the quote?",
        "Omar: Yes & the delivery dates.",
        "Okay, send it over WhatsApp.",
      ].join("\n"),
    );
  });

  test("SubRip: numbers and timings go; italics and positioning too", () => {
    const srt =
      "1\n00:00:01,000 --> 00:00:03,000\n{\\an8}<i>Assalam o Alaikum</i>\n\n2\n00:00:03,500 --> 00:00:05,000\nWe can deliver\non Monday.\n";
    expect(transcriptText("srt", encode(srt))).toBe("Assalam o Alaikum\nWe can deliver on Monday.");
  });

  test("plain text keeps its lines; a byte-order mark is dropped", () => {
    expect(transcriptText("txt", encode("﻿Agent: Hello\r\n\r\n  Customer:   Hi  \n"))).toBe(
      "Agent: Hello\nCustomer: Hi",
    );
  });

  test("Word documents: one line per paragraph", () => {
    const docx = makeDocx(["Agent: Hello Sara", "Sara: Price & dates <soon>", ""]);
    expect(transcriptText("docx", docx)).toBe("Agent: Hello Sara\nSara: Price & dates <soon>");
  });

  test("text that isn't UTF-8 is refused", () => {
    expect(() => transcriptText("txt", new Uint8Array([0xff, 0xfe, 0x00, 0xd8]))).toThrow(
      "isn't readable text",
    );
  });
});
