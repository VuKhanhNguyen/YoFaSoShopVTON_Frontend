export type ChatTextSegment = {
  type: "text" | "bold" | "italic" | "code";
  text: string;
};

const INLINE_TOKEN_RE = /(\*\*[^*\n]+?\*\*|`[^`\n]+?`|\*[^*\n]+?\*)/g;

/**
 * Parses lightweight inline markdown (**bold**, *italic*, `code`, # headings, - / * bullets)
 * into segments for native nested <Text> rendering with zero external dependencies.
 */
export function parseChatMarkdown(raw: string): ChatTextSegment[] {
  if (!raw) return [];

  const normalized = raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const heading = line.match(/^\s*#{1,6}\s+(.+?)\s*$/);
      if (heading) return `**${heading[1]}**`;
      return line.replace(/^\s*[-*]\s+/, "• ");
    })
    .join("\n");

  const segments: ChatTextSegment[] = [];
  let lastIndex = 0;

  for (const match of normalized.matchAll(INLINE_TOKEN_RE)) {
    const token = match[0];
    const index = match.index ?? 0;

    if (index > lastIndex) {
      const plain = normalized.slice(lastIndex, index).replace(/\*\*/g, "");
      if (plain) segments.push({ type: "text", text: plain });
    }

    if (token.startsWith("**") && token.endsWith("**")) {
      segments.push({ type: "bold", text: token.slice(2, -2) });
    } else if (token.startsWith("`") && token.endsWith("`")) {
      segments.push({ type: "code", text: token.slice(1, -1) });
    } else if (token.startsWith("*") && token.endsWith("*")) {
      segments.push({ type: "italic", text: token.slice(1, -1) });
    } else {
      segments.push({ type: "text", text: token.replace(/\*\*/g, "") });
    }

    lastIndex = index + token.length;
  }

  if (lastIndex < normalized.length) {
    const tail = normalized.slice(lastIndex).replace(/\*\*/g, "");
    if (tail) segments.push({ type: "text", text: tail });
  }

  return segments;
}
