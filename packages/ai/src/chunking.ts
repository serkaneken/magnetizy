export interface ChunkOptions {
  /** Upper bound per chunk; small enough that one chunk answers one question. */
  maxChars?: number;
  /** Tail of the previous chunk repeated at the start of the next, so facts split at a boundary stay findable. */
  overlapChars?: number;
}

/** Collapses runs of spaces but keeps paragraph breaks, which are the preferred split points. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Splits text into units no longer than maxChars: paragraphs, then sentences, then words. */
function units(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\n\n/)) {
    if (paragraph.length <= maxChars) {
      out.push(paragraph);
      continue;
    }
    for (const sentence of paragraph.split(/(?<=[.!?…])\s+/)) {
      if (sentence.length <= maxChars) {
        out.push(sentence);
        continue;
      }
      let current = "";
      for (const word of sentence.split(" ")) {
        // A single word longer than maxChars (e.g. a URL) is cut as-is
        for (let i = 0; i < word.length; i += maxChars) {
          const piece = word.slice(i, i + maxChars);
          if (current && current.length + 1 + piece.length > maxChars) {
            out.push(current);
            current = piece;
          } else {
            current = current ? `${current} ${piece}` : piece;
          }
        }
      }
      if (current) out.push(current);
    }
  }
  return out.filter(Boolean);
}

function overlapTail(chunk: string, overlapChars: number): string {
  if (overlapChars <= 0 || chunk.length <= overlapChars) return "";
  const tail = chunk.slice(-overlapChars);
  // Start at a word boundary so the overlap doesn't begin mid-word
  const space = tail.indexOf(" ");
  return space === -1 ? "" : tail.slice(space + 1);
}

export function chunkText(
  text: string,
  { maxChars = 1000, overlapChars = 150 }: ChunkOptions = {},
): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const unit of units(normalizeText(text), maxChars)) {
    const joined = current ? `${current}\n${unit}` : unit;
    if (joined.length <= maxChars) {
      current = joined;
      continue;
    }
    chunks.push(current);
    const tail = overlapTail(current, overlapChars);
    current = tail && tail.length + 1 + unit.length <= maxChars ? `${tail}\n${unit}` : unit;
  }
  if (current) chunks.push(current);
  return chunks;
}
