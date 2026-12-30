import { markdown } from "bun";

export interface KeywordList {
  readonly name: string;
  readonly keywords: readonly string[];
}

// Separate blocks so a phrase cannot span a heading and the following paragraph.
const block = (text: string) => `${text}\n\n`;
const fileOrUrl =
  /(?<![\w\p{L}.~-])(?:[a-z]+:\/\/|[\w\p{L}.~-]*[\\/])[^\s`"'<>，。；：！？、）】」》]*|(?<![\w\p{L}-])[\w\p{L}-]+(?:\.[\w-]+)+/giu;
const omit = () => "\n\n";

function prose(input: string): string {
  return markdown
    .render(input, {
      paragraph: block,
      heading: block,
      listItem: block,
      code: omit,
      blockquote: omit,
      image: omit,
      link: (label, { href }) => (label === href ? " " : label),
    })
    .replace(fileOrUrl, "\n\n");
}

function key(text: string): string {
  return text.toLowerCase().replace(/\s+/gu, " ");
}

function pattern(word: string): string {
  const start = /^[a-z0-9_]/.test(word) ? "(?<![a-z0-9_])" : "";
  const end = /[a-z0-9_]$/.test(word) ? "(?![a-z0-9_])" : "";
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+");
  return start + literal + end;
}

/** Longest alternative wins at a given position. Keep first spelling and mention order. */
export function keywordMatcher(lists: readonly KeywordList[]) {
  const owners = new Map<string, string[]>();
  for (const { name, keywords } of lists) {
    for (const keyword of keywords) {
      const word = key(keyword.trim());
      const names = owners.get(word);
      if (names) {
        if (!names.includes(name)) names.push(name);
      } else owners.set(word, [name]);
    }
  }
  const words = [...owners.keys()].sort((a, b) => b.length - a.length);
  const matcher = words.length ? new RegExp(words.map(pattern).join("|"), "gi") : undefined;
  return (text: string) => {
    const groups = new Map<string, string[]>();
    if (!matcher) return groups;
    const seen = new Set<string>();
    for (const paragraph of prose(text).split(/\n\s*\n/)) {
      for (const [original] of paragraph.matchAll(matcher)) {
        const word = key(original);
        if (seen.has(word)) continue;
        seen.add(word);
        for (const name of owners.get(word)!) {
          const group = groups.get(name);
          if (group) group.push(original);
          else groups.set(name, [original]);
        }
      }
    }
    return groups;
  };
}
