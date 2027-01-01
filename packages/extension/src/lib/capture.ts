import { STYLE_ALLOWLIST, STYLE_INITIAL_VALUES } from "@pinnables/shared";
import type { CapturedElement } from "./messages";

import { OVERLAY_HOST_ID } from "./overlay-host";

export { OVERLAY_HOST_ID };

/**
 * CSS initial values, per property. A captured style set that repeats the
 * defaults for thirty properties buries the handful that actually differ, so
 * anything still sitting at its initial value is dropped.
 */
export function readComputedStyles(el: Element): Record<string, string> {
  const computed = getComputedStyle(el);
  const out: Record<string, string> = {};
  for (const property of STYLE_ALLOWLIST) {
    const value = computed.getPropertyValue(property).trim();
    if (!value) continue;
    if (STYLE_INITIAL_VALUES[property] === value) continue;
    out[property] = value;
  }
  return out;
}

/** A selector that is specific enough to re-find the element but not brittle. */
export function buildSelector(el: Element): string {
  if (el.id) return `#${CSS.escape(el.id)}`;

  const parts: string[] = [];
  let node: Element | null = el;
  let depth = 0;

  while (node && node !== document.body && depth < 4) {
    let part = node.tagName.toLowerCase();
    const classes = Array.from(node.classList)
      .filter((c) => !/^(ng-|css-|sc-|jsx-)/.test(c) && !/\d{4,}/.test(c))
      .slice(0, 2);
    if (classes.length) part += classes.map((c) => `.${CSS.escape(c)}`).join("");

    const parent = node.parentElement;
    if (parent) {
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === node!.tagName);
      if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
    }

    parts.unshift(part);
    if (node.id) break;
    node = node.parentElement;
    depth += 1;
  }
  return parts.join(" > ");
}

/** A coarser, more stable fallback than the selector. */
export function buildDomPath(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node !== document.documentElement) {
    let part = node.tagName.toLowerCase();
    if (node.id) part += `#${node.id}`;
    else if (node.classList.length) part += `.${node.classList[0]}`;
    parts.unshift(part);
    node = node.parentElement;
  }
  return parts.join(" > ");
}

type FiberNode = {
  return: FiberNode | null;
  elementType?: { name?: string; displayName?: string } | string | null;
  _debugSource?: { fileName?: string; lineNumber?: number; columnNumber?: number };
};

function findFiber(el: Element): FiberNode | null {
  const key = Object.keys(el).find(
    (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"),
  );
  return key ? ((el as unknown as Record<string, FiberNode>)[key] ?? null) : null;
}

/**
 * Source mapping. The build-time plugin stamping data-pin-source is the primary
 * path and the only one that is reliable; fiber introspection reads dev-only
 * internals that have already changed across React versions (_debugSource was
 * removed in React 19), so it is a best-effort fallback.
 */
export function findSourceFile(el: Element): string | null {
  const stamped = el.closest("[data-pin-source]")?.getAttribute("data-pin-source");
  if (stamped) return stamped;

  let fiber = findFiber(el);
  let hops = 0;
  while (fiber && hops < 12) {
    const src = fiber._debugSource;
    if (src?.fileName) {
      const file = src.fileName.replace(/^.*\/(src\/)/, "$1");
      return src.lineNumber ? `${file}:${src.lineNumber}` : file;
    }
    fiber = fiber.return;
    hops += 1;
  }
  return null;
}

const MAX_USED_IN = 4;

const COMPONENTS_REQUEST = "pinnables:components";
const COMPONENTS_ATTR = "data-pin-components";
const MAX_COMPONENTS = 6;

export interface ComponentFrame {
  name: string;
  source: string;
  /** The function this component is defined inside (`createCard`), when it is. */
  within?: string;
}

/** A function's name and nothing else: the page wrote it, and a pin goes into a prompt. */
const IDENTIFIER = /^[A-Za-z_$][\w$]{0,79}$/;

export interface PageAnswer {
  /** Innermost first, each with the file it is defined in. */
  components: ComponentFrame[];
  /** The project's absolute path, when the plugin recorded one. */
  root: string | null;
  /** The lines that wrote this element's components and ancestors, nearest first, one per file. */
  usedIn: string[];
  /** The line that wrote this element's contents, when another file did. */
  filledFrom: string | null;
}

/**
 * The components that rendered this element, innermost first, each with the
 * file it is defined in.
 *
 * The DOM stamp names the line that wrote the element. When that line is in a
 * wrapper (an adapter, a layout, a portal outlet), the component the user
 * means is further up, and only React knows who that is. The page helper
 * (page-helper.ts) runs where React's tree is visible; this asks it through a
 * DOM event and reads its answer off the element. Without the helper, without
 * React, or without the build plugin the answer is empty and nothing else
 * changes.
 */
export function askPage(el: Element): PageAnswer {
  const none: PageAnswer = { components: [], root: null, usedIn: [], filledFrom: null };
  try {
    el.removeAttribute(COMPONENTS_ATTR);
    el.dispatchEvent(new CustomEvent(COMPONENTS_REQUEST));
    const raw = el.getAttribute(COMPONENTS_ATTR);
    el.removeAttribute(COMPONENTS_ATTR);
    if (!raw) return none;
    const parsed = JSON.parse(raw) as { components?: unknown; root?: unknown; usedIn?: unknown; filledFrom?: unknown } | null;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.components)) return none;
    const components = parsed.components
      .filter(
        (frame): frame is ComponentFrame =>
          typeof frame === "object" &&
          frame !== null &&
          typeof (frame as ComponentFrame).name === "string" &&
          typeof (frame as ComponentFrame).source === "string",
      )
      .slice(0, MAX_COMPONENTS)
      .map((frame) => ({
        name: frame.name.slice(0, 80),
        source: frame.source.slice(0, 240),
        ...(typeof frame.within === "string" && IDENTIFIER.test(frame.within) ? { within: frame.within } : {}),
      }));
    const root = typeof parsed.root === "string" && parsed.root.length > 0 ? parsed.root.slice(0, 1024) : null;
    const usedIn = (Array.isArray(parsed.usedIn) ? parsed.usedIn : [])
      .filter((line): line is string => typeof line === "string" && line.length > 0)
      .slice(0, MAX_USED_IN)
      .map((line) => line.slice(0, 240));
    const filledFrom =
      typeof parsed.filledFrom === "string" && parsed.filledFrom.length > 0 ? parsed.filledFrom.slice(0, 240) : null;
    return { components, root, usedIn, filledFrom };
  } catch {
    return none;
  }
}

/** Just the component list; see `askPage`. */
export function findComponents(el: Element): ComponentFrame[] {
  return askPage(el).components;
}

/**
 * Where a shared component is used, read off its stamped ancestors.
 *
 * `<Button>Invite</Button>` never reaches the DOM with a stamp of its own, but
 * the host elements around it do. The first ancestor from each other file is
 * the closest line that can be named. Layout components sit on the same path
 * as the page that wrote the label, so several files are kept, nearest first.
 */
export function findUsedIn(el: Element): string[] {
  const own = el.closest("[data-pin-source]");
  const seen = new Set([fileOf(own?.getAttribute("data-pin-source"))]);
  const used: string[] = [];
  let node = own?.parentElement?.closest("[data-pin-source]");
  while (node && used.length < MAX_USED_IN) {
    const stamp = node.getAttribute("data-pin-source");
    const file = fileOf(stamp);
    if (stamp && !seen.has(file)) {
      seen.add(file);
      used.push(stamp);
    }
    node = node.parentElement?.closest("[data-pin-source]");
  }
  return used;
}

/**
 * The page's answer when React gave one: it names the line where this copy is
 * used even when that file draws nothing around it. The DOM's ancestors are
 * the fallback.
 */
export function usedInFor(el: Element, page: PageAnswer): string[] {
  return page.usedIn.length > 0 ? page.usedIn : findUsedIn(el);
}

export interface StyleRule {
  file: string;
  selector: string;
  depth: number;
  /** Other components this rule styles too; absent when it styles only this one. */
  alsoStyles?: string[];
  /**
   * Not a stylesheet rule: the element is styled by utility classes (Tailwind's)
   * written on it. `file` is then the element's own source line and `selector`
   * the classes, so the agent edits the classes instead of looking for a rule.
   */
  utility?: boolean;
}

const MAX_STYLE_RULES = 8;
const MAX_STYLE_DEPTH = 2;
const STYLESHEET = /\.(?:css|scss|sass|less|styl|stylus|pcss|postcss)(?:\?.*)?$/i;
/**
 * Vite's CSS modules name a class `_<name>_<hash>_<line>` unless the project
 * sets its own pattern. The file says `.name`, so that is what the agent is told.
 */
const MODULE_CLASS = /\._([A-Za-z0-9_-]+?)_[0-9a-z]{5}_\d+(?![\w-])/g;

/**
 * The stylesheet rules that style this element and the two elements above it,
 * nearest first, each with the file it is written in. A style change usually
 * lands in one of them, so the agent can open the stylesheet with the source
 * instead of finding it from the source a turn later. Only Vite's development
 * sheets name their file; generated sheets (Tailwind's) and rules that match
 * every element would point at the wrong place, so they are left out.
 *
 * An element styled by a generated sheet's utility classes gets one more
 * entry, last, saying so (see `utilityClassesOf`).
 */
export function findStyleRules(el: Element, root: string | null): StyleRule[] {
  const found = root ? projectStyleRules(el, root) : [];
  const utility = utilityClassesOf(el);
  return utility ? [...found, utility] : found;
}

function projectStyleRules(el: Element, root: string): StyleRule[] {
  const base = `${root.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
  const sheets: Array<{ file: string; rules: CSSStyleRule[] }> = [];
  for (const sheet of Array.from(document.styleSheets ?? [])) {
    const owner = sheet.ownerNode as Element | null;
    const id = owner?.getAttribute?.("data-vite-dev-id")?.replace(/\\/g, "/");
    if (!id || !STYLESHEET.test(id) || !id.startsWith(base)) continue;
    if (owner?.textContent?.includes("--tw-")) continue;
    let rules: CSSStyleRule[];
    try {
      rules = styleRulesOf(sheet.cssRules);
    } catch {
      continue;
    }
    const file = id.slice(base.length).replace(/\?.*$/, "");
    // The path comes from the page. One that climbs out of the project is not a
    // stylesheet of this project, whatever folder it starts from.
    if (file.split("/").includes("..")) continue;
    sheets.push({ file, rules });
  }
  const found: StyleRule[] = [];
  const seen = new Set<string>();
  let node: Element | null = el;
  for (let depth = 0; node && node !== document.body && depth <= MAX_STYLE_DEPTH; depth += 1) {
    for (const { file, rules } of sheets) {
      for (const rule of rules) {
        if (found.length >= MAX_STYLE_RULES) return found;
        if (!rule.selectorText || matchesEverything(rule.selectorText)) continue;
        let matched = false;
        try {
          matched = node.matches(rule.selectorText);
        } catch {
          // A selector this browser cannot parse styles nothing here.
        }
        if (!matched) continue;
        const selector = truncate(rule.selectorText.replace(MODULE_CLASS, ".$1"), 120);
        const key = `${file} ${selector}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const alsoStyles = otherComponentsStyled(node, rule.selectorText, file);
        found.push(alsoStyles.length > 0 ? { file, selector, depth, alsoStyles } : { file, selector, depth });
      }
    }
    node = node.parentElement;
  }
  return found;
}

/** Tailwind's and UnoCSS's generated sheets set variables with these prefixes. */
const UTILITY_SHEET = /--(?:tw|un)-/;
const MAX_UTILITY_SCAN = 20000;
const MAX_UTILITY_TEXT = 78;

/**
 * The utility classes written on this element, as one entry at its own source
 * line. Tailwind's sheet is generated, so there is no rule in the project to
 * name; the styles are the classes in `className`, and saying so keeps the
 * agent from looking for a stylesheet that is not there.
 *
 * Any sheet counts, Vite's or not, because no file is read from it: only
 * whether it defines the element's own classes. It needs the element's own
 * stamp, since that line is where its classes are written.
 */
function utilityClassesOf(el: Element): StyleRule | null {
  const stamp = el.getAttribute?.("data-pin-source");
  const classes = Array.from(el.classList ?? []);
  if (!stamp || classes.length === 0) return null;

  const defined = new Set<string>();
  for (const sheet of Array.from(document.styleSheets ?? [])) {
    try {
      const rules = utilityRulesOf(sheet.cssRules);
      const text = (sheet.ownerNode as Element | null)?.textContent ?? "";
      // A linked sheet has no text to look at, only its rules.
      const generated = UTILITY_SHEET.test(text) || rules.all.some((rule) => UTILITY_SHEET.test(rule.cssText ?? ""));
      if (!generated) continue;
      for (const selector of rules.utilities) {
        const written = unescapeSelector(selector);
        for (const name of classes) {
          if (!defined.has(name) && mentionsClass(written, name)) defined.add(name);
        }
      }
    } catch {
      // A sheet from another origin cannot be read, so it names nothing.
    }
  }
  const mine = classes.filter((name) => defined.has(name));
  if (mine.length === 0) return null;

  let selector = "";
  for (const name of mine) {
    if (selector && selector.length + name.length + 1 > MAX_UTILITY_TEXT) {
      selector += " …";
      break;
    }
    selector += selector ? ` ${name}` : name;
  }
  return { file: stamp, selector, depth: 0, utility: true };
}

/**
 * Every rule in a sheet, and the selectors that can be utilities: all of them
 * where the sheet has no layers (Tailwind 3), and only those in the
 * `utilities` layer where it has (Tailwind 4), so a class from `components`
 * is not called a utility. Conditions are walked whether or not they apply
 * now: `lg:flex` is on the element at every width.
 */
function utilityRulesOf(
  list: CSSRuleList | ArrayLike<CSSRule>,
  layer: string | null = null,
  out: { all: CSSRule[]; utilities: string[] } = { all: [], utilities: [] },
): { all: CSSRule[]; utilities: string[] } {
  for (const rule of Array.from(list)) {
    if (out.all.length >= MAX_UTILITY_SCAN) break;
    out.all.push(rule);
    const group = rule as CSSRule & { cssRules?: CSSRuleList; selectorText?: string; name?: string };
    const selector = typeof group.selectorText === "string" ? group.selectorText : null;
    if (selector !== null && (layer === null || layer === "utilities")) out.utilities.push(selector);
    // A layer block has a name and no selector; a rule nested in a rule keeps its layer.
    const inner = selector === null && typeof group.name === "string" && group.name ? group.name : layer;
    if (group.cssRules) utilityRulesOf(group.cssRules, inner, out);
  }
  return out;
}

/** `.hover\:bg-blue-500:hover` → `.hover:bg-blue-500:hover`, as the class is written. */
function unescapeSelector(selector: string): string {
  return selector
    .replace(/\\([0-9a-fA-F]{1,6}) ?/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\(.)/g, "$1");
}

/** Whether `.name` is in the selector as a whole class, not the start of a longer one. */
function mentionsClass(selector: string, name: string): boolean {
  let from = selector.indexOf(`.${name}`);
  while (from !== -1) {
    const next = selector[from + name.length + 1];
    if (next === undefined || !/[\w-]/.test(next)) return true;
    from = selector.indexOf(`.${name}`, from + 1);
  }
  return false;
}

const MAX_ALSO_STYLES = 3;
const MAX_SELECTOR_MATCHES = 200;

/**
 * Components other than the one that wrote `node` that this rule styles too,
 * so the agent knows that editing the rule in place changes them as well.
 * Two things on the page say so: another component's element on this page
 * matches the selector, or the rule is in a stylesheet named after a component
 * (`TeamRow.css`) that is neither this element's nor one around it, which
 * styles that component wherever it appears, this page or not.
 */
function otherComponentsStyled(node: Element, selectorText: string, file: string): string[] {
  // Without the build plugin's stamp there is no telling whose element this is.
  const own = componentOf(node);
  if (!own) return [];
  const others = new Set<string>();
  try {
    const matches = Array.from(document.querySelectorAll(selectorText)).slice(0, MAX_SELECTOR_MATCHES);
    for (const match of matches) {
      const name = componentOf(match);
      if (name && name !== own) others.add(name);
    }
  } catch {
    // A selector the page cannot look up names nobody.
  }
  const owner = /([^/]+?)(?:\.module)?\.[a-z]+$/i.exec(file)?.[1];
  // `owner` is letters and digits only, so it is safe inside the selector.
  if (owner && /^[A-Z][A-Za-z0-9]*$/.test(owner) && owner !== own && !node.closest(`[data-pin-component="${owner}"]`)) {
    others.add(owner);
  }
  return [...others].slice(0, MAX_ALSO_STYLES);
}

/** The component that wrote this element, by the build plugin's stamp. */
function componentOf(el: Element): string | null {
  const stamped = el.closest("[data-pin-source]");
  if (!stamped) return null;
  return stamped.getAttribute("data-pin-component") || fileOf(stamped.getAttribute("data-pin-source")).replace(/^.*\/|\.[^.]*$/g, "") || null;
}

/** Style rules in order, including those inside conditions that apply now. */
function styleRulesOf(list: CSSRuleList | ArrayLike<CSSRule>, out: CSSStyleRule[] = []): CSSStyleRule[] {
  for (const rule of Array.from(list)) {
    const group = rule as CSSRule & { cssRules?: CSSRuleList; media?: MediaList; selectorText?: string };
    if (typeof group.selectorText === "string") out.push(rule as CSSStyleRule);
    else if (group.cssRules) {
      if (group.media && !window.matchMedia?.(group.media.mediaText).matches) continue;
      styleRulesOf(group.cssRules, out);
    }
  }
  return out;
}

/** `*`, `:root`, `*, ::before, ::after` and the like style every element alike. */
function matchesEverything(selector: string): boolean {
  return selector.replace(/\*|::?[\w-]+|\bhtml\b|\bbody\b|[\s,>+~()]/g, "") === "";
}

/** `src/Button.jsx:5` → `src/Button.jsx`. */
function fileOf(stamp: string | null | undefined): string {
  return (stamp ?? "").replace(/:\d+$/, "");
}

/** Every element on this page the same source line produced, this one included. */
export function findCopies(el: Element): Element[] {
  const own = el.closest("[data-pin-source]");
  const stamp = own?.getAttribute("data-pin-source");
  if (!own || !stamp) return [el];
  return Array.from(el.ownerDocument.querySelectorAll("[data-pin-source]")).filter(
    (other) => other.getAttribute("data-pin-source") === stamp,
  );
}

/** Colour properties that are not the same on every copy. */
export function findVariedColors(copies: Element[]): string[] {
  if (copies.length < 2) return [];
  const styles = copies.map((copy) => getComputedStyle(copy));
  return ["color", "background-color", "border-color"].filter((property) => {
    // An undrawn border still reports a colour, inherited from the text.
    if (property === "border-color" && styles.every((s) => s.borderStyle === "none")) return false;
    return new Set(styles.map((s) => s.getPropertyValue(property))).size > 1;
  });
}

/**
 * The component this element is written in.
 *
 * The plugin stamps the name beside the line. An element with a line and no
 * name used to take the nearest name above it, and that is its parent's: a
 * button was called by its layout's name, beside a line in the button's own
 * file. A name is only worth having when it is from the file the line is in:
 * the element's own, a parent's stamped in that file, or the component of
 * that file that React says rendered it. Failing those, none.
 */
export function findComponentName(el: Element, components: ComponentFrame[] = []): string | null {
  const named = el.closest("[data-pin-component]");
  const stamped = named?.getAttribute("data-pin-component");
  const placed = el.closest("[data-pin-source]");
  if (stamped && placed) {
    const file = fileOf(placed.getAttribute("data-pin-source"));
    if (named === placed || fileOf(named?.getAttribute("data-pin-source")) === file) return stamped;
    return components.find((frame) => fileOf(frame.source) === file)?.name || null;
  }
  if (stamped) return stamped;

  let fiber = findFiber(el);
  let hops = 0;
  while (fiber && hops < 12) {
    const type = fiber.elementType;
    if (type && typeof type !== "string") {
      const name = type.displayName ?? type.name;
      if (name && /^[A-Z]/.test(name)) return name;
    }
    fiber = fiber.return;
    hops += 1;
  }
  return null;
}

const HEADING = "h1, h2, h3, h4, h5, h6, [role='heading']";
/**
 * Landmarks that wrap a whole region of the page rather than one piece of
 * content. These are named before any heading found inside them: a heading in
 * the site header belongs to some menu within it, not to the header — vercel.com
 * has a mega-menu whose first heading is "Agent Stack", which is a true fact
 * about a dropdown and a wrong name for the masthead.
 *
 * `figure`, `form`, `dialog` and `table` are deliberately not here. A heading
 * inside those is genuinely theirs.
 */
const REGIONS = new Set(["header", "footer", "nav", "main", "aside"]);
const LANDMARKS: Record<string, string> = {
  nav: "nav",
  header: "header",
  footer: "footer",
  main: "main",
  aside: "aside",
  form: "form",
  figure: "figure",
  dialog: "dialog",
  table: "table",
};

/**
 * Words a person typed into a class name, as opposed to a framework's output.
 *
 * Only compound classes qualify — `logo-strip`, `site-footer`, `hero_banner`.
 * A bare `grid` or `banner` is as likely to be a utility class as a name, and
 * on a Tailwind page every element would answer to one.
 */
const CLASS_VOCABULARY = new Set([
  "banner", "hero", "masthead", "header", "footer", "nav", "navbar", "sidebar",
  "logo", "logos", "marquee", "toolbar", "modal", "dialog", "drawer", "carousel",
  "gallery", "testimonial", "pricing", "cta", "callout", "breadcrumb", "pagination",
  "avatar", "thumbnail", "badge", "tooltip", "accordion", "tabs", "stepper",
]);

function humanize(token: string): string {
  return token.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
}

function classHint(el: Element): string {
  for (const name of Array.from(el.classList)) {
    if (!/[-_]/.test(name)) continue;
    if (/^(ng-|css-|sc-|jsx-)/.test(name) || /\d{4,}/.test(name)) continue;
    // Tailwind's variants (`@lg:flex`, `hover:bg-x`) are never authored names.
    if (name.includes(":") || name.includes("[")) continue;
    const words = name.toLowerCase().split(/[-_]+/);
    if (words.some((word) => CLASS_VOCABULARY.has(word))) return humanize(name);
  }
  return "";
}

/**
 * What the element is made of, when it is made of named pictures.
 *
 * This is the rung that names a logo strip. Marketing pages label their logos
 * for screen readers and nothing else — no text, no heading, no landmark — so
 * the only words in a row of eight customer marks are the eight names on the
 * marks themselves. Naming it after the first one would be a lie about the
 * other seven, so it says how many it stood among.
 */
function graphicNames(el: Element): string {
  const seen: string[] = [];
  el.querySelectorAll("img, svg, [role='img']").forEach((graphic) => {
    const name =
      graphic.getAttribute("aria-label") ??
      graphic.getAttribute("alt") ??
      (graphic.tagName === "svg" ? (graphic.querySelector("title")?.textContent ?? null) : null);
    const trimmed = name?.replace(/\s+/g, " ").trim();
    // Deduplicated: a marquee repeats its row to scroll seamlessly, and the
    // second copy is the same logo, not a second customer.
    if (trimmed && !seen.includes(trimmed)) seen.push(trimmed);
  });

  if (seen.length === 0) return "";
  if (seen.length === 1) return seen[0];
  const pair = `${seen[0]}, ${seen[1]}`;
  const rest = seen.length - 2;
  return rest > 0 ? `${pair} + ${rest}` : pair;
}

/** The name the page's author wrote for assistive tech, if they wrote one. */
function authoredName(el: Element): string {
  const label = el.getAttribute("aria-label");
  if (label?.trim()) return label;

  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const named = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    if (named.trim()) return named;
  }

  const title = el.getAttribute("title");
  if (title?.trim()) return title;

  if (el.tagName === "IMG") {
    const alt = el.getAttribute("alt");
    if (alt?.trim()) return alt;
  }
  const svgTitle = el.tagName === "svg" ? el.querySelector("title")?.textContent : null;
  if (svgTitle?.trim()) return svgTitle;

  return "";
}

/**
 * What to call an element the build knows nothing about.
 *
 * On your own app the dev plugin stamps a component name and none of this runs.
 * Off it — a competitor's page, a design you are borrowing from — there is no
 * name anywhere, and the ladder below is a descent through progressively weaker
 * evidence, each rung still something a person could point at on screen:
 *
 *   1. the name its author wrote for screen readers, which is the closest thing
 *      to a component name that exists on a site you do not own
 *   2. its region, when it is one of the five that wrap a whole page area
 *   3. its heading, which names a section by what the section says — better than
 *      the flattened text, where the heading arrives fused to the body copy
 *   4. its own text
 *   5. the names of the pictures inside it, for components made of icons
 *   6. its remaining landmark or role
 *   7. a class somebody wrote by hand, when the class says something
 *   8. the picker's own words, exactly as the hover chip said them a moment ago
 *
 * Five is where the interesting case lives. Vercel's customer strip is a plain
 * div of utility classes with no label, no heading, no text and no landmark —
 * every rung above it comes back empty — and yet the words are right there, on
 * the logos: `svg aria-label="OpenAI"`, seven times over. "Blackbox, Charles
 * Schwab + 5" is a name; "div" is a shrug.
 *
 * Eight still exists because seven can miss, and "div · 1276×108" is at least
 * true and already the language on screen.
 */
export function describeElement(el: Element): string {
  const authored = authoredName(el);
  if (authored) return truncate(authored, 28);

  const tag = el.tagName.toLowerCase();
  if (REGIONS.has(tag)) return tag;

  const heading = el.matches(HEADING) ? el : el.querySelector(HEADING);
  const headingText = heading?.textContent?.trim();
  if (headingText) return truncate(headingText, 28);

  const text = (el.textContent ?? "").trim();
  if (text) return truncate(text, 28);

  const graphics = graphicNames(el);
  if (graphics) return truncate(graphics, 28);

  const role = el.getAttribute("role");
  const landmark = LANDMARKS[tag] ?? (role ? role.toLowerCase() : null);
  if (landmark) return landmark;

  const hint = classHint(el);
  if (hint) return truncate(hint, 28);

  const rect = el.getBoundingClientRect();
  return `${el.tagName.toLowerCase()} · ${Math.round(rect.width)}×${Math.round(rect.height)}`;
}

/**
 * Password fields are redacted from the pixels, not just the DOM — a screenshot
 * shows whatever is on screen. Opaque covers go up, the shot is taken, the
 * covers come down. Returns the undo.
 */
export function maskSensitive(): () => void {
  /*
   * A text selection is part of the screenshot.
   *
   * Clicking around to choose an element leaves highlighted words behind, and
   * `captureVisibleTab` photographs the page as it is — so the pin arrives with
   * a blue band across it and the agent is handed a picture of the component
   * plus whatever was selected a moment earlier. The selection is state of the
   * session, never of the component.
   *
   * Ranges are put back rather than dropped: the user did not ask to lose their
   * selection, they asked for a picture without it.
   */
  const selection = window.getSelection();
  const ranges: Range[] = [];
  if (selection) {
    for (let i = 0; i < selection.rangeCount; i += 1) ranges.push(selection.getRangeAt(i).cloneRange());
    selection.removeAllRanges();
  }

  const uncover = coverSensitive();

  return () => {
    uncover();
    if (selection && ranges.length > 0) {
      selection.removeAllRanges();
      for (const range of ranges) selection.addRange(range);
    }
  };
}

/**
 * The covers alone, for a shot nobody clicked for. Version shots fire on a
 * timer while the user may be typing, and clearing the selection then would
 * take their caret with it.
 */
export function coverSensitive(): () => void {
  const targets = document.querySelectorAll<HTMLElement>(
    'input[type="password"], [data-pin-redact]',
  );
  const covers: HTMLElement[] = [];

  for (const target of targets) {
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const cover = document.createElement("div");
    cover.setAttribute("data-pinnables-cover", "");
    Object.assign(cover.style, {
      position: "fixed",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      background: "#292c33",
      borderRadius: getComputedStyle(target).borderRadius,
      zIndex: "2147482999",
      pointerEvents: "none",
    });
    document.body.appendChild(cover);
    covers.push(cover);
  }

  return () => covers.forEach((c) => c.remove());
}

/** The markup, minus any password a server wrote into a value attribute. */
function htmlWithoutPasswords(el: Element): string {
  const password = 'input[type="password"][value]';
  if (!el.matches(password) && !el.querySelector(password)) return el.outerHTML;
  const copy = el.cloneNode(true) as Element;
  if (copy.matches(password)) copy.removeAttribute("value");
  for (const field of copy.querySelectorAll(password)) field.removeAttribute("value");
  return copy.outerHTML;
}

function truncate(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length > max ? `${collapsed.slice(0, max)}…` : collapsed;
}

/**
 * The stable route identity for both history- and hash-routed applications.
 *
 * A normal fragment such as `#pricing` is an in-page anchor, not a new screen.
 * Hash routers, however, put the entire route after `#` (`#/settings` or
 * `#!/settings`). In that case the hash path is the route; ignoring it merges
 * every screen in the app into `/` and makes pins and drawings bleed between
 * pages.
 */
export function routeForLocation(
  value: Pick<Location, "pathname" | "search" | "hash"> = window.location,
): string {
  if (value.hash.startsWith("#!/")) return value.hash.slice(2);
  if (value.hash.startsWith("#/")) return value.hash.slice(1);
  return value.pathname + value.search;
}

export function measureElement(el: Element): CapturedElement {
  const copies = findCopies(el);
  const rect = el.getBoundingClientRect();
  const page = askPage(el);
  return {
    rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    devicePixelRatio: window.devicePixelRatio || 1,
    url: location.href,
    route: routeForLocation(),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    selector: buildSelector(el),
    domPath: buildDomPath(el),
    outerHtml: truncate(htmlWithoutPasswords(el), 600),
    classList: Array.from(el.classList),
    elementText: truncate(el.textContent ?? "", 120),
    elementLabel: describeElement(el),
    componentName: findComponentName(el, page.components),
    sourceFile: findSourceFile(el),
    components: page.components,
    projectRoot: page.root,
    usedIn: usedInFor(el, page),
    filledFrom: page.filledFrom,
    styledBy: findStyleRules(el, page.root),
    sourceCount: copies.length,
    variedColors: findVariedColors(copies),
    computedStyles: readComputedStyles(el),
  };
}

/**
 * Re-find a pinned element after navigation or a hot reload. Layered, in
 * descending confidence — below the text-match rung we would rather report
 * "not found" and show the screenshot than highlight the wrong node.
 */
export function refindElement(pin: {
  selector: string;
  domPath: string;
  elementText: string;
}): { element: Element; confidence: number } | null {
  const trySelector = (sel: string): Element | null => {
    try {
      const matches = document.querySelectorAll(sel);
      return matches.length === 1 ? matches[0] : null;
    } catch {
      return null;
    }
  };

  const bySelector = trySelector(pin.selector);
  if (bySelector) return { element: bySelector, confidence: 1 };

  const byPath = trySelector(pin.domPath);
  if (byPath) return { element: byPath, confidence: 0.8 };

  if (pin.elementText.length > 8) {
    const needle = pin.elementText.replace(/…$/, "");
    const candidates = Array.from(document.body.querySelectorAll("*")).filter(
      (el) => el.children.length < 12 && (el.textContent ?? "").includes(needle),
    );
    // The deepest match is the tightest wrapper around the text.
    const deepest = candidates[candidates.length - 1];
    if (deepest) return { element: deepest, confidence: 0.55 };
  }

  return null;
}

/**
 * Which element a mark should hang off.
 *
 * The frozen-frame model made marks durable by making the world under them
 * dead. Anchoring keeps them durable while the world stays alive: store a mark
 * as fractions of an element's box and it moves and resizes with that element
 * through any reflow, because it is measured in the same units the layout is.
 *
 * The walk goes up from whatever is under the mark's centre until it finds a box
 * that contains the whole mark, so a circle drawn *around* a card anchors to the
 * card's container rather than to the card it encloses. `body` is the last
 * resort — a mark on it scales with the page, which is where we started.
 */
export function anchorForBox(box: {
  x: number;
  y: number;
  width: number;
  height: number;
}): { element: Element; rect: DOMRect } {
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const start = document.elementFromPoint(centre.x - scrollX, centre.y - scrollY);
  let node: Element | null =
    start && !start.closest(`#${OVERLAY_HOST_ID}`) ? start : document.body;

  // A mark thinner than a hairline in one axis still needs a real box to sit in.
  const pad = 1;
  while (node && node !== document.body) {
    const rect = node.getBoundingClientRect();
    const contains =
      rect.left + scrollX <= box.x + pad &&
      rect.top + scrollY <= box.y + pad &&
      rect.right + scrollX >= box.x + box.width - pad &&
      rect.bottom + scrollY >= box.y + box.height - pad;
    if (contains && rect.width > 0 && rect.height > 0) return { element: node, rect };
    node = node.parentElement;
  }
  return { element: document.body, rect: document.body.getBoundingClientRect() };
}

/** The anchor's box in document coordinates, which is the space marks are stored in. */
export function documentRect(element: Element): { x: number; y: number; width: number; height: number } {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height };
}
