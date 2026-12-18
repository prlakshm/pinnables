/**
 * The one piece of Pinnables that runs in the page's own JavaScript world.
 *
 * The content script lives in Chrome's isolated world. It shares the DOM with
 * the page but none of its JavaScript objects, so React's fiber tree is
 * invisible to it, and the fiber tree is the only record of which component
 * rendered which element. A wrapper that writes `<div>{children}</div>` stamps
 * that div with its own file, and nothing in the DOM says who the caller was.
 *
 * So the worker injects this function into the page world
 * (`chrome.scripting.executeScript` with `world: "MAIN"`), where it answers a
 * two questions: which components, each with the file it is defined in,
 * rendered this element, and which lines wrote it and its ancestors, so the
 * agent can open the file where this copy is used, even when that file
 * draws no DOM of its own around it. The question
 * arrives as a DOM event and the answer goes back as an attribute, because the
 * DOM is the one thing both worlds share. `askPage` in capture.ts asks, reads
 * and removes it in one task.
 *
 * Self-contained on purpose: executeScript sends the function's source text,
 * so nothing outside its body exists when it runs.
 */
export function installPageHelper(): void {
  const REQUEST_EVENT = "pinnables:components";
  const ANSWER_ATTR = "data-pin-components";
  const MAX_COMPONENTS = 6;
  const MAX_USED_IN = 4;
  const MAX_HOPS = 250;
  const SOURCE_ATTR = "data-pin-source";

  const flagged = window as unknown as { __pinnablesPageHelper?: boolean };
  if (flagged.__pinnablesPageHelper) return;
  flagged.__pinnablesPageHelper = true;

  type Fiber = { return?: Fiber | null; type?: unknown; elementType?: unknown; memoizedProps?: unknown };
  type Tag = { source?: unknown; name?: unknown };
  type Tags = WeakMap<object, Tag>;

  const fiberOf = (el: Element): Fiber | null => {
    for (const key of Object.keys(el)) {
      if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) {
        return (el as unknown as Record<string, Fiber | undefined>)[key] ?? null;
      }
    }
    return null;
  };

  // The build plugin files every component definition in a WeakMap under this
  // key, with its name and line (TAG_HELPER_SOURCE in the vite plugin).
  // Untagged components (libraries, React internals) are skipped.
  const TAGS_KEY = Symbol.for("pinnables.tags");
  // The project's absolute path, recorded by the plugin during development.
  const ROOT_KEY = Symbol.for("pinnables.root");
  // Contexts sit in the tree like components but render nothing of their own.
  const NOT_COMPONENTS = new Set([Symbol.for("react.context"), Symbol.for("react.provider"), Symbol.for("react.consumer")]);

  const tagOf = (tags: Tags, candidate: unknown): { name: string; source: string } | null => {
    if (!candidate || (typeof candidate !== "function" && typeof candidate !== "object")) return null;
    if (NOT_COMPONENTS.has((candidate as { $$typeof?: symbol }).$$typeof as symbol)) return null;
    const tag = tags.get(candidate as object);
    if (!tag || typeof tag.source !== "string") return null;
    return { name: typeof tag.name === "string" ? tag.name : "", source: tag.source };
  };

  const fileOf = (source: string | undefined): string | undefined => source?.replace(/:\d+$/, "");

  document.addEventListener(
    REQUEST_EVENT,
    (event) => {
      const el = event.target;
      if (!(el instanceof Element)) return;
      const found: Array<{ name: string; source: string }> = [];
      // The plugin stamps component elements as well as DOM ones, and React
      // keeps each stamp in the props of the fiber it wrote. A component's
      // stamp is the line that used it: `<Button>New order</Button>` in the
      // page, where the label is. One line per file, nearest first; the
      // element's own file is where it is drawn, not where it is used.
      const usedIn: string[] = [];
      const seen = new Set([fileOf(el.closest(`[${SOURCE_ATTR}]`)?.getAttribute(SOURCE_ATTR) ?? undefined)]);
      // Read on every request: modules loaded after the helper add to it.
      const tags = (globalThis as unknown as Record<symbol, Tags | undefined>)[TAGS_KEY];
      let fiber = fiberOf(el);
      for (let hops = 0; fiber && hops < MAX_HOPS && ((tags && found.length < MAX_COMPONENTS) || usedIn.length < MAX_USED_IN); hops += 1) {
        // memo() keeps its tag on elementType; everything else has it on type.
        const tag = tags ? (tagOf(tags, fiber.elementType) ?? tagOf(tags, fiber.type)) : null;
        // One entry per file in a row: a Tooltip, its Provider and its Trigger
        // all live in tooltip.tsx, and three lines of that would crowd out the
        // file that used them. The innermost of the run is kept.
        if (tag && found.length < MAX_COMPONENTS && fileOf(found[found.length - 1]?.source) !== fileOf(tag.source)) found.push(tag);
        const props = fiber.memoizedProps;
        const stamp = props && typeof props === "object" ? (props as Record<string, unknown>)[SOURCE_ATTR] : undefined;
        if (typeof stamp === "string" && usedIn.length < MAX_USED_IN && !seen.has(fileOf(stamp))) {
          seen.add(fileOf(stamp));
          usedIn.push(stamp);
        }
        fiber = fiber.return ?? null;
      }
      const root = (globalThis as unknown as Record<symbol, unknown>)[ROOT_KEY];
      el.setAttribute(ANSWER_ATTR, JSON.stringify({ components: found, root: typeof root === "string" ? root : null, usedIn }));
    },
    true,
  );
}
