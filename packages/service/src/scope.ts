/*
 * When an instruction says how far a change goes ("only this card", "leave the
 * others alone", "all the buttons"), the service finds those words and states
 * the answer. Left to notice them, agents read a label like "only this card:
 * background #f4f7ff" as a color change, apply the default for color, and
 * recolor every copy.
 */

/**
 * `count` and `variants` are set when the words count the copies ("all 3 buttons") or name variants
 * ("all variants"): then copies that a variant styles differently change too.
 */
export type StatedScope = { scope: "one" | "every" | "page"; words: string; count?: number; variants?: true };

/** "this page", "this screen": copies on the page you're looking at, not the component everywhere. */
const PAGE = String.raw`(?:page|screen|view|route)`;
const PAGES = String.raw`(?:pages|screens|views|routes)`;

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
const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** The number of copies the words count: "all 3 buttons" is 3, "both of them" is 2. */
function countIn(words: string): number | undefined {
  if (/\bboth\b/i.test(words)) return 2;
  const n = words.match(new RegExp(String.raw`\b(${COUNT})\b`, "i"))?.[1]?.toLowerCase();
  if (!n) return undefined;
  const value = NUMBERS[n] ?? Number(n);
  return value >= 2 ? value : undefined;
}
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
  /*
   * "Just on this page" names a page, not a copy, so it comes first: "these four tiles, just on
   * this page" is every copy here and none elsewhere. A part of the page ("this page header") is not one.
   */
  const page = matches(text, [
    String.raw`\b(?:only|just)\s+(?:(?:on|in|for)\s+)?(?:${THIS}|the\s+current)\s+${PAGE}\b(?!'s\b|\s+(?:${one}|${many}|${PARTS}|header|heading|title|nav|footer)\b)`,
    String.raw`\b(?:(?:on|in|for)\s+)?(?:${THIS}|the\s+current)\s+${PAGE}\s+${ONLY}`,
    // A page by name: "only on the orders page", "on the home page only".
    String.raw`\b(?:only|just)\s+(?:on|in|for)\s+the\s+[a-z-]+\s+${PAGE}\b`,
    String.raw`\b(?:on|in|for)\s+the\s+[a-z-]+\s+${PAGE}\s+${ONLY}`,
    String.raw`\b(?:here\s+${ONLY}|(?:only|just)\s+here\b)`,
    String.raw`\bkeep\s+(?:it|this|them|the\s+change)\s+(?:to|on)\s+(?:${THIS}|the\s+current)\s+${PAGE}\b`,
    String.raw`${NEGATION}\s+(?:[a-z']+\s+){0,2}?(?:the\s+)?other\s+${PAGES}\b`,
    String.raw`\b(?:leave|keep)\s+(?:all\s+)?(?:the\s+)?other\s+${PAGES}\b`,
    String.raw`\b(?:the\s+)?other\s+${PAGES}\s*[:,]?\s*(?:(?:should|can|will|must)\s+)?(?:(?:stay|stays|remain|remains)(?:\s+the\s+same|\s+as\s+(?:is|it\s+is|they\s+are))?|unchanged|untouched|as\s+(?:is|it\s+is|they\s+are))\b`,
    // "Everywhere else" only when it is kept as it is; "here and everywhere else" is every copy.
    String.raw`(?:${NEGATION}\s+(?:[a-z']+\s+){0,2}?|\b(?:leave|keep)\s+)(?:everywhere|anywhere)\s+else\b`,
    String.raw`\b(?:everywhere|anywhere)\s+else\s*[:,]?\s*(?:(?:should|can|will|must)\s+)?(?:(?:stay|stays|remain|remains)(?:\s+the\s+same|\s+as\s+(?:is|it\s+is|they\s+are))?|unchanged|untouched|as\s+(?:is|it\s+is|they\s+are))\b`,
  ]);
  if (page.length > 0) {
    const longest = page.reduce((a, b) => (b.words.length > a.words.length ? b : a));
    return { scope: "page", words: longest.words.trim().replace(/\s+/g, " ") };
  }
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
    String.raw`\b(?:the|these|those)\s+${COUNT}\s+${MODS}(?:${many})\b`,
    // Variants: "all variants", "including the variants", "across all the button variants", "variants too".
    String.raw`\b(?:all|every|each)\s+(?:of\s+)?(?:the\s+|my\s+|our\s+)?${MODS}variants?\b`,
    String.raw`\b(?:including|incl\.?|plus)\s+(?:the\s+|all\s+(?:the\s+)?)?${MODS}variants?\b`,
    String.raw`\b(?:regardless\s+of|across|whatever)\s+(?:the\s+|all\s+(?:the\s+)?|every\s+)?${MODS}variants?\b`,
    String.raw`\bvariants?\s+(?:too|as\s+well|included)\b`,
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
  const words = longest.words.trim().replace(/\s+/g, " ");
  if (ones.length > 0) return { scope: "one", words };
  const count = [longest, ...every].map((hit) => countIn(hit.words)).find((n) => n !== undefined);
  const variants = every.some((hit) => /\bvariants?\b/i.test(hit.words));
  return { scope: "every", words, ...(count ? { count } : {}), ...(variants ? { variants: true as const } : {}) };
}

/** "Every copy" never reaches other components that happen to share a rule. */
export const OWN_COPIES_ONLY =
  `"Every copy" means copies of this component only: if a rule it uses also styles other components ` +
  `("also styles" under "styled by"), leave that rule as it is and give this component its own rule. `;

/** The prompt sentence for a stated scope. It replaces the defaults, so nothing competes with it. */
export function statedScopeHint({ scope, words, count, variants }: StatedScope): string {
  if (scope === "every" && (count || variants)) {
    return (
      `The pinned element may be one copy of a shared component. The instruction says "${words}", ` +
      `so change ${count ? `all ${count} of them` : "every copy in every variant"}, including any that a variant, size or class ` +
      `styles differently, whatever the kind of change: edit the shared component's styles, and wherever a variant or class ` +
      `sets the changed property differently, change it there too, so each copy shows the change. For text, change every ` +
      `place a copy's text is written. Never replace a prop or children with a fixed value in the shared component. ` +
      OWN_COPIES_ONLY
    );
  }
  if (scope === "page") {
    return (
      `The pinned element may be one copy of a shared component that other pages use too. The instruction says "${words}", ` +
      `so change the copies on this page and no others, whatever the kind of change: leave the shared component's own styles ` +
      `as they are, because other pages use them. Make the change in this page's code instead: a rule in this page's own ` +
      `stylesheet under "styled by", scoped to this page's container, or a prop, class or inline style passed where the copies ` +
      `are written in the nearest "used in" file, adding a pass-through prop to the component if it has none. `
    );
  }
  return scope === "one"
    ? `The pinned element may be one copy of a shared component. The instruction says "${words}", ` +
        `so change only this copy, whatever the kind of change: edit where this copy is written, in the ` +
        `nearest "used in" file, on this copy's line. Pass it a prop, class or inline style there, adding a ` +
        `pass-through prop to the component if it has none, and leave the shared component's own styles as they are. `
    : `The pinned element may be one copy of a shared component. The instruction says "${words}", ` +
        `so change every copy, whatever the kind of change: edit the shared component's styles, or for text, ` +
        `every place a copy's text is written, and never replace a prop or children with a fixed value in the shared component. ` +
        OWN_COPIES_ONLY;
}
