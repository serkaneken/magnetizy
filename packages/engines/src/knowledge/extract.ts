import { parse } from "node-html-parser";
import { extractText, getDocumentProxy } from "unpdf";

/** Page chrome that repeats on every page and drowns out the content. */
const NOISE =
  "script, style, noscript, svg, iframe, template, nav, header, footer, form, button, [aria-hidden=true]";
const BLOCK = "p, div, section, article, li, tr, br, h1, h2, h3, h4, h5, h6, dd, dt, blockquote, pre";

export function htmlToText(html: string): { title: string | null; text: string } {
  const root = parse(html, { comment: false });
  const title = root.querySelector("title")?.text.trim() || null;
  for (const el of root.querySelectorAll(NOISE)) el.remove();
  const body = root.querySelector("main") ?? root.querySelector("body") ?? root;
  // Keep block boundaries as paragraph breaks so chunking can split on them
  for (const el of body.querySelectorAll(BLOCK)) el.insertAdjacentHTML("afterend", "\n\n");
  const text = body.text
    .replace(/&nbsp;/g, " ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text };
}

export async function pdfToText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: true });
  return text.trim();
}
