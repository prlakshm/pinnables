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

/**
 * Up to two words that say which copies: "all four small cards", "only the deployments card".
 * Never "other" ("every other row" is a stripe) or a word like "of" or "sides"
 * ("padding on all sides of the cards" says nothing about copies).
 */
const MODS = String.raw`(?:(?!(?:other|of|on|in|to|for|and|or|with|at|by|from|the|a|an|sides?|corners?|edges?)\b)[a-z0-9-]+\s+){0,2}`;
const COUNT = String.raw`(?:\d+|two|three|four|five|six|seven|eight|nine|ten)`;
/** What is changed, so "only the button text" names a part, not a copy. */
const PARTS = String.raw`(?:text|label|title|heading|background|bg|fill|colou?r|border|padding|margin|font|icon|shadow|radius|corners?|width|height|size|style)`;
/** "Only" that says how much, not which: "make the card only 2px wider". */
const ONLY = String.raw`only\b(?!\s+(?:\d|(?:a\s+(?:bit|little|tad)|slightly|by|if|when)\b))`;

/** "this" and "that", and the same with one letter dropped, doubled or swapped ("ths one alone"), leaving out real words like "his". */
function slips(word: string): string[] {
  const out = new Set([word]);
  for (let i = 0; i < word.length; i++) {
    out.add(word.slice(0, i) + word.slice(i + 1));
    out.add(word.slice(0, i + 1) + word.slice(i));
    if (i < word.length - 1) out.add(word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2));
  }
  return [...out];
}
const THIS = `(?:${[...slips("this"), ...slips("that")].filter((w) => !["his", "hat", "tat"].includes(w)).join("|")})`;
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
  const others = String.raw`(?:the\s+)?(?:others\b|rest\b(?!\s+of)|other\s+(?:${COUNT}\b(?:\s+${MODS}(?:${one}|${many})\b)?|${MODS}(?:${one}|${many})\b))`;
  const ones = matches(text, [
    String.raw`\b(?:only|just)\s+(?:(?:on|for|in|to)\s+)?${THIS}\b(?:\s+${MODS}(?:${one})\b)?`,
    String.raw`\b(?:only|just)\s+(?:(?:on|for|in|to)\s+)?the\s+${MODS}(?:${one})\b(?!'s|\s+${PARTS}\b)`,
    String.raw`\b${THIS}\s+${ONLY}`,
    String.raw`\b(?:${THIS}\s+|the\s+)?${MODS}(?:${one})\s+${ONLY}`,
    // "ths one alone: background ...", but "leave this one alone" means the opposite.
    String.raw`(?<!\b(?:leave|let|keep)\s+(?:[a-z']+\s+){0,3})\b(?:${THIS}|the)\s+${MODS}(?:${one})\s+alone\b`,
    String.raw`\b(?:leave|keep)\s+(?:all\s+)?${others}`,
    String.raw`${NEGATION}\s+(?:[a-z']+\s+){0,3}?${others}`,
    String.raw`\b${others}\s*[:,]?\s*(?:(?:should|can|will|must|need\s+to)\s+)?(?:stay|stays|remain|remains|keep|keeps|unchanged|untouched|as\s+(?:is|they\s+are))\b`,
  ])
    // "not just the one I clicked" asks for more than this copy.
    .filter((hit) => !NEGATED.test(text.slice(Math.max(0, hit.index - 40), hit.index)));
  const every: typeof ones = [];
  for (const hit of matches(text, [
    String.raw`\ball\s+(?:of\s+)?(?:them|these|those)\b(?:\s+${MODS}(?:${many})\b)?`,
    String.raw`\ball\s+(?:of\s+)?(?:the\s+|my\s+|our\s+)?${MODS}(?:${many})\b`,
    String.raw`\b(?:every|each)\s+(?:single\s+)?${MODS}(?:${one})\b`,
    String.raw`\beach\s+of\s+(?:them|these|those|the\s+${MODS}(?:${many}))\b`,
    String.raw`\bboth\s+(?:of\s+(?:them|these|those|the\s+${MODS}(?:${many}))|(?:the\s+|these\s+|those\s+)?${MODS}(?:${many}))\b`,
    String.raw`\beverywhere\b|\bglobally\b`,
  ])) {
    // "not all of them" asks for this copy.
    const negation = text.slice(Math.max(0, hit.index - 40), hit.index).match(NEGATED)?.[0];
    if (negation) ones.push({ index: hit.index - negation.length, words: negation + hit.words });
    else every.push(hit);
  }
  // Both at once ("this card only, and all the buttons") is for the agent to read.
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
