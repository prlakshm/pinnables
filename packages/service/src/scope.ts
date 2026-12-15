/*
 * When an instruction says how far a change goes ("only this card", "leave the
 * others alone", "all the buttons"), the service finds those words and states
 * the answer. Left to notice them, agents read a label like "only this card:
 * background #f4f7ff" as a color change, apply the default for color, and
 * recolor every copy.
 */

export type StatedScope = { scope: "one" | "every"; words: string };

const COPY_NOUNS = ["one", "copy", "instance", "version", "component", "element", "card", "button", "row", "tile", "chip", "tag", "badge", "pill", "cell", "tab"];

function plural(noun: string): string {
  if (/[^aeiou]y$/.test(noun)) return `${noun.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/.test(noun)) return `${noun}es`;
  return `${noun}s`;
}

/** Words that name a copy: generic ones, plus the last word of each component's name. */
function nounsFor(components: readonly (string | null | undefined)[]): { one: string; many: string } {
  const nouns = new Set(COPY_NOUNS);
  for (const name of components) {
    const last = name?.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean).at(-1);
    if (last) nouns.add(last);
  }
  return { one: [...nouns].join("|"), many: [...nouns].map(plural).join("|") };
}

/** "Every other row" is a stripe, not every copy. */
const MOD = String.raw`(?:(?!other\b)[a-z-]+\s+)?`;
const NEGATION = String.raw`(?:\b[a-z]+n't|\bnot|\bnever|\bwithout|\binstead\s+of|\brather\s+than)`;
const NEGATED = new RegExp(String.raw`${NEGATION}\s+(?:[a-z']+\s+){0,2}$`, "i");

function matches(text: string, patterns: string[]): { index: number; words: string }[] {
  return patterns.flatMap((pattern) =>
    [...text.matchAll(new RegExp(pattern, "gi"))].map((m) => ({ index: m.index ?? 0, words: m[0] })),
  );
}

/** The scope the instruction states, or null when it leaves that to the kind of change. */
export function statedScope(
  instruction: string,
  components: readonly (string | null | undefined)[] = [],
): StatedScope | null {
  // A new label in quotes is content: changing a label to "Only this week" states no scope.
  const text = instruction
    .replace(/"[^"]*"|“[^”]*”/g, (quoted) => " ".repeat(quoted.length))
    .replace(/’/g, "'");
  const { one, many } = nounsFor(components);
  const others = String.raw`(?:the\s+)?(?:others\b|rest\b(?!\s+of)|other\s+${MOD}(?:${one}|${many})\b)`;
  const ones = matches(text, [
    String.raw`\b(?:only|just)\s+(?:(?:on|for|in|to)\s+)?(?:this|that)\b(?:\s+${MOD}(?:${one})\b)?`,
    String.raw`\bthis\s+(?:${MOD}(?:${one})\s+)?only\b`,
    String.raw`\b(?:leave|keep)\s+(?:all\s+)?${others}`,
    String.raw`${NEGATION}\s+(?:[a-z']+\s+){0,3}?${others}`,
  ]);
  const every: typeof ones = [];
  for (const hit of matches(text, [
    String.raw`\ball\s+(?:of\s+)?(?:them|these|those)\b(?:\s+${MOD}(?:${many})\b)?`,
    String.raw`\ball\s+(?:of\s+)?(?:the\s+|my\s+|our\s+)?${MOD}(?:${many})\b`,
    String.raw`\b(?:every|each)\s+(?:single\s+)?${MOD}(?:${one})\b`,
    String.raw`\beach\s+of\s+(?:them|these|those|the\s+${MOD}(?:${many}))\b`,
    String.raw`\bboth\s+(?:of\s+(?:them|these|those)|(?:the\s+|these\s+|those\s+)?${MOD}(?:${many}))\b`,
    String.raw`\beverywhere\b|\bglobally\b`,
  ])) {
    // "not all of them" asks for this copy.
    const negation = text.slice(Math.max(0, hit.index - 40), hit.index).match(NEGATED)?.[0];
    if (negation) ones.push({ index: hit.index - negation.length, words: negation + hit.words });
    else every.push(hit);
  }
  // Both at once ("not only this one but every card") is for the agent to read.
  if (ones.length > 0 && every.length > 0) return null;
  const hits = ones.length > 0 ? ones : every;
  if (hits.length === 0) return null;
  const longest = hits.reduce((a, b) => (b.words.length > a.words.length ? b : a));
  return { scope: ones.length > 0 ? "one" : "every", words: longest.words.trim().replace(/\s+/g, " ") };
}

/** The prompt sentence for a stated scope. It replaces the defaults, so nothing competes with it. */
export function statedScopeHint({ scope, words }: StatedScope): string {
  return scope === "one"
    ? `The pinned element may be one copy of a shared component. The instruction says "${words}", ` +
        `so change only this copy, whatever the kind of change: edit where this copy is written, in the ` +
        `nearest "used in" file, on this copy's line. Pass it a prop, class or inline style there, adding a ` +
        `pass-through prop to the component if it has none, and leave the shared component's own styles as they are. `
    : `The pinned element may be one copy of a shared component. The instruction says "${words}", ` +
        `so change every copy, whatever the kind of change: edit the shared component's styles, or for text, ` +
        `every place a copy's text is written, and never replace a prop or children with a fixed value in the shared component. `;
}
