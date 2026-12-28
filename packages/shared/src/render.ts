import type { Board, Pin } from "./schema.js";
import { computeStyleDiff, formatStyles } from "./styles.js";
import { describeDrawings } from "./drawings.js";

/**
 * The compact manifest — what `get_board` returns and what `brief.md`
 * contains. Deliberately terse: a 20-pin board must stay under ~5k tokens so
 * the agent can hold the whole board and still have room to work. Full styles,
 * markup, and DOM context live behind `get_pin_context`.
 */
export function renderBoardManifest(
  board: Board,
  /** The folder the agent works in, when the caller knows it (see `locate`). */
  project?: string,
  /** By pin id, the files a pin's plain HTML page could be (see `renderPinContext`). */
  pageFiles: Record<string, readonly string[]> = {},
): string {
  const lines: string[] = [];
  const pins = [...board.pins].sort((a, b) => a.order - b.order);

  lines.push(`# Board: ${board.title}`);
  lines.push(
    `${pins.length} pins · ${new Set(pins.map((p) => p.route)).size} routes · status: ${board.status}`,
  );

  if (board.globalInstruction.trim()) {
    lines.push("", `**Applies to every pin:** ${board.globalInstruction}`);
  }

  lines.push("", "## Pins", "");
  for (const pin of pins) {
    lines.push(`### ${pin.id} — ${describePin(pin)}  [${pin.status}]`);
    const { source } = written(pin);
    lines.push(
      `route \`${pin.route}\` · ${pin.viewport.width}×${pin.viewport.height}` +
        (pin.captureState && pin.captureState !== "default" ? ` · state: ${pin.captureState}` : ""),
    );
    if (pin.kind === "region") {
      // A region pin has no element identity by construction — it marks an
      // area, so the screenshot is the specification and the agent has to look.
      lines.push(`region · ${describeDrawings(pin.drawings) || "no marks"} · see screenshot`);
    } else {
      const files = source ? [] : (pageFiles[pin.id] ?? []);
      if (source) lines.push(`source \`${locate(pin, source, project)}\``);
      else if (files.length === 0) lines.push("source unresolved");
      else lines.push(`source ${files.map((file) => `\`${file}\``).join(" or ")} (plain HTML page, no line known)`);
    }
    // Exact numbers belong in pin context, but the manifest has to say they
    // exist — otherwise an agent working from the manifest alone reads a vague
    // note and never learns the user already specified the answer.
    const edits = Object.keys(pin.styleEdits);
    if (edits.length > 0) {
      lines.push(`requested values for ${edits.join(", ")} — see \`get_pin_context\``);
    }
    lines.push(`> ${pin.annotation}`);
    // History, not instruction: these already reached an agent as live
    // messages. Listed so the board reads coherently, marked so nobody
    // implements them a second time.
    for (const sent of pin.liveSends) {
      lines.push(`> (already delivered live ${sent.at}) ${sent.text}`);
    }
    lines.push("");
  }

  if (board.relationships.length > 0) {
    lines.push("## Relationships", "");
    for (const rel of board.relationships) {
      lines.push(renderRelationship(board, rel.id));
      lines.push("");
    }
  }

  lines.push(
    "---",
    `Call \`get_pin_context\` with a pin id for full styles, markup, DOM path, and screenshot path.`,
  );
  return lines.join("\n");
}

/**
 * A relationship rendered as an instruction the agent can act on — including
 * the computed before → after values, which is the whole point. "Make A match
 * B" is something the agent has to interpret; three concrete value changes are
 * something it can apply.
 */
export function renderRelationship(board: Board, relationshipId: string): string {
  const rel = board.relationships.find((r) => r.id === relationshipId);
  if (!rel) return `Relationship ${relationshipId} not found.`;

  const byId = new Map(board.pins.map((p) => [p.id, p]));
  const source = byId.get(rel.sourcePinId);
  if (!source) return `Relationship ${rel.id}: source pin ${rel.sourcePinId} is missing.`;

  const lines: string[] = [];
  lines.push(`### ${rel.id} — ${rel.type}`);
  lines.push(`source \`${rel.sourcePinId}\` ${describePin(source)}${sourceSuffix(source)}`);

  for (const targetId of rel.targetPinIds) {
    const target = byId.get(targetId);
    if (!target) {
      lines.push(`target \`${targetId}\` — pin missing from board`);
      continue;
    }
    lines.push(`target \`${targetId}\` ${describePin(target)}${sourceSuffix(target)}`);

    const diff = computeStyleDiff(source, target, rel.properties);
    if (diff.length === 0) {
      lines.push("  (no differences across the selected properties)");
      continue;
    }
    const width = Math.max(...diff.map((d) => d.property.length));
    for (const entry of diff) {
      lines.push(`  ${entry.property.padEnd(width)}  ${entry.from}  →  ${entry.to}`);
    }
  }

  if (rel.exception.trim()) lines.push(`note: ${rel.exception}`);
  if (rel.instruction.trim()) lines.push(`> ${rel.instruction}`);
  return lines.join("\n");
}

/**
 * A source path as an agent can open it: absolute when the build plugin
 * recorded where the project lives, as stamped otherwise. Agents' file tools
 * want absolute paths, and handed `components/Card.tsx` they tend to try
 * `/components/Card.tsx` first.
 *
 * That record comes from the page. Given `project`, the folder the agent works
 * in, it is used only when it lies inside that folder: the repo itself, or an
 * app in a folder of it. A page that places its project anywhere else has its
 * paths placed under `project`, so the agent is never sent to a folder it was
 * not started in.
 */
export function locate(pin: Pick<Pin, "projectRoot">, source: string, project?: string): string {
  const reported = pin.projectRoot;
  const root = project && reported && !inside(project, reported) ? project : reported;
  if (!root || source.startsWith("/") || /^[A-Za-z]:[\\/]/.test(source)) return source;
  const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return `${root.replace(/[\\/]+$/, "")}${separator}${source}`;
}

/**
 * Whether `path` is `folder` or lies under it, compared as written: `.` and
 * `..` are resolved and links are not, since this also runs where there is no
 * disk. A relative path is inside nothing.
 */
function inside(folder: string, path: string): boolean {
  const outer = absoluteParts(folder);
  const inner = absoluteParts(path);
  if (!outer || !inner || outer.length > inner.length) return false;
  return outer.every((part, index) => part === inner[index]);
}

function absoluteParts(path: string): string[] | null {
  const drive = /^[A-Za-z]:[\\/]/.test(path) ? path.slice(0, 2).toUpperCase() : null;
  if (!drive && !path.startsWith("/")) return null;
  const parts: string[] = [];
  for (const part of (drive ? path.slice(2) : path).split(drive ? /[\\/]+/ : /\/+/)) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return drive ? [drive, ...parts] : parts;
}

/**
 * Everything about one pin. Fetched on demand so the manifest stays small —
 * the agent asks for this only for pins it is actually about to edit.
 */
export function renderPinContext(
  board: Board,
  pin: Pin,
  /**
   * Absolute path to the pin's screenshot. Resolving it needs the filesystem,
   * which the extension bundle can't import — so callers that have a disk pass
   * it in and everyone else falls back to the stored relative path.
   */
  screenshotPath: string = pin.screenshotPath,
  /**
   * The folder the agent works in, when the caller knows it. Paths go under it
   * rather than under a folder the page names elsewhere (see `locate`).
   */
  project?: string,
  /**
   * The files this pin's page could be, when it has no build stamp and is a
   * plain HTML page. Finding them needs the filesystem, so a caller with a
   * disk passes them in (see `page-files.ts`).
   */
  pageFiles: readonly string[] = [],
): string {
  const lines: string[] = [];

  lines.push(`# ${pin.id} — ${describePin(pin)}`);
  lines.push("");
  lines.push(`status      ${pin.status}`);
  lines.push(`url         ${pin.url}`);
  lines.push(`route       ${pin.route}`);
  lines.push(`viewport    ${pin.viewport.width}×${pin.viewport.height}`);
  lines.push(`state       ${pin.captureState}`);
  if (pin.kind === "region") {
    lines.push(`marks       ${describeDrawings(pin.drawings) || "none"}`);
    lines.push(`screenshot  ${screenshotPath}`);
    lines.push("");
    lines.push(`## Instruction`);
    lines.push(pin.annotation);
    lines.push("");
    lines.push(
      "This pin marks an *area*, not a component — it has no selector or source file " +
        "of its own. The screenshot is the specification; open it to see what was " +
        "circled. Each mark records the element it was drawn over, which is the " +
        "closest thing here to a target.",
    );
  } else {
    const { source, wrapper, component } = written(pin);
    if (source || pageFiles.length === 0) {
      lines.push(`source      ${source ? locate(pin, source, project) : "unresolved"}`);
      if (wrapper) {
        lines.push(
          `wrapper     ${locate(pin, wrapper, project)}   ` +
            `(${pin.componentName ? `${pin.componentName}: ` : ""}shared, and it draws only the outer tag; ` +
            "what is inside this element is written at the source line)",
        );
      } else if (pin.sourceFile && pin.filledFrom) {
        lines.push(
          `filled from ${locate(pin, pin.filledFrom, project)}   ` +
            "(source draws the element; what is inside it is written in this file)",
        );
      }
    } else {
      // No stamp means no line, but the markup is in this pin and in that file.
      const note =
        pageFiles.length === 1
          ? "(plain HTML page: no line known, search the file for the markup below)"
          : "(plain HTML page, one of these: no line known, search for the markup below)";
      lines.push(`source      ${pageFiles.join(" · ")}   ${note}`);
    }
    // Innermost first. When `source` is a wrapper's line, the component the user
    // means is one of these, and each comes with the file to open for it.
    const components = pin.components ?? [];
    if (components.length > 0) {
      const width = Math.max(...components.map((frame) => frame.name.length));
      components.forEach((frame, index) => {
        const label = index === 0 ? "rendered by " : "            ";
        // A component made inside a function has a plain name (`Card`) and
        // the name people use is the function's (`createCard`). Said once, on
        // the row for the component that drew this element. A board can come
        // from disk, so only a function's name is ever printed here.
        const within = index === 0 && frame.within && /^[A-Za-z_$][\w$]{0,79}$/.test(frame.within) ? frame.within : null;
        lines.push(
          `${label}${frame.name.padEnd(width)}  ${locate(pin, frame.source, project)}` +
            (within ? `   (defined inside ${within}())` : ""),
        );
      });
    }
    // Boards reach here from disk and from older extensions, so both may be absent.
    const usedIn = pin.usedIn ?? [];
    const copies = pin.sourceCount ?? 1;
    if (usedIn.length > 0) {
      lines.push(`used in     ${usedIn.map((line) => locate(pin, line, project)).join(" · ")}   (nearest first)`);
    }
    // Said outright because agents otherwise spend a step searching for the
    // component to confirm a line the build wrote.
    if (pin.sourceFile) {
      lines.push("paths       recorded by the build, so they are exact: no need to search for them or confirm them");
    }
    // Grouped by file so the agent sees which stylesheets to open with the source.
    const byFile = new Map<string, string[]>();
    for (const rule of pin.styledBy ?? []) {
      if (rule.utility) continue;
      // A rule that other components use too is named as such, so it is not
      // edited in place for a change meant for this element alone.
      const notes = [
        rule.depth === 0 ? "" : rule.depth === 1 ? "parent" : `${rule.depth} up`,
        rule.alsoStyles?.length ? `also styles ${rule.alsoStyles.join(", ")}` : "",
      ].filter(Boolean);
      const where = notes.length > 0 ? ` (${notes.join("; ")})` : "";
      byFile.set(rule.file, [...(byFile.get(rule.file) ?? []), `${rule.selector}${where}`]);
    }
    [...byFile].forEach(([file, selectors], index) => {
      lines.push(`${index === 0 ? "styled by   " : "            "}${locate(pin, file)}   ${selectors.join(" · ")}`);
    });
    // Tailwind and the like: the styles are classes on the element, so the
    // place to edit is its own line, and there is no rule to go looking for.
    const utility = (pin.styledBy ?? []).find((rule) => rule.utility);
    if (utility) {
      lines.push(
        `${byFile.size === 0 ? "styled by   " : "            "}${locate(pin, utility.file, project)}   ` +
          `utility classes in className (${utility.selector}): no stylesheet rule to edit`,
      );
    }
    if (copies > 1) {
      lines.push(`copies      ${copies} elements on this page share ${wrapper ? "the wrapper's line" : "that source line"}`);
    }
    if (copies > 1) {
      const varied = pin.variedColors ?? [];
      lines.push(`colors      ${varied.length > 0 ? `copies differ in ${varied.join(", ")}` : "the same on every copy"}`);
    }
    lines.push(`component   ${component ?? "unknown"}`);
    // Only worth a line when the two differ — otherwise it repeats itself.
    if (pin.name?.trim() && pin.name.trim() !== component) {
      lines.push(`called      ${pin.name.trim()}   (the user's name for it)`);
    }
    lines.push(`selector    ${pin.selector}`);
    lines.push(`dom path    ${pin.domPath}`);
    lines.push(`screenshot  ${screenshotPath}`);
    lines.push("");
    // A Send carries its own instruction; a pin without a note of its own
    // would otherwise show a second, empty instruction heading.
    if (pin.annotation.trim()) {
      lines.push(`## Instruction`);
      lines.push(pin.annotation);
      lines.push("");
    }
    lines.push(`## Captured styles`);
    lines.push(formatStyles(pin.computedStyles));
    lines.push("");
    // Requested values are their own section rather than a patched style block:
    // the agent needs both numbers to know what it is changing, and a merged
    // block would read as the current state of the component.
    const edits = Object.entries(pin.styleEdits);
    if (edits.length > 0) {
      lines.push(`## Requested values`);
      lines.push("These were typed into the inspector. Treat them as the target.");
      lines.push("");
      for (const [property, wanted] of edits) {
        const current = pin.computedStyles[property] ?? "unset";
        lines.push(`- \`${property}\`  ${current} → **${wanted}**`);
      }
      lines.push("");
    }
    lines.push(`## Markup`);
    lines.push("```html");
    lines.push(pin.outerHtml);
    lines.push("```");
  }

  if (pin.liveSends.length > 0) {
    lines.push("", "## Already delivered live");
    lines.push("Sent to an agent as they were written — history, not new work.");
    for (const sent of pin.liveSends) lines.push(`- (${sent.at}) ${sent.text}`);
  }

  const related = board.relationships.filter(
    (r) => r.sourcePinId === pin.id || r.targetPinIds.includes(pin.id),
  );
  if (related.length > 0) {
    lines.push("", `## Relationships involving this pin`, "");
    for (const rel of related) lines.push(renderRelationship(board, rel.id), "");
  }

  return lines.join("\n");
}

/**
 * What to call this pin to the agent.
 *
 * A user-given name is how the instructions talk about the thing — "make the
 * revenue card match" means nothing unless the agent knows which component that
 * is. So both travel: the name the person uses, and the component the code uses,
 * because the first is needed to read the instruction and the second to find the
 * file.
 */
function describePin(pin: Pin): string {
  if (pin.kind === "region") return pin.elementText.trim() || "marked region";
  const code = written(pin).component ?? pin.elementText.trim().slice(0, 40);
  const given = pin.name?.trim();
  if (given && code && given !== code) return `${given} (${code})`;
  return given || code || pin.selector;
}

function sourceSuffix(pin: Pin): string {
  const { source } = written(pin);
  return source ? ` \`${source}\`` : "";
}

/**
 * The line to open for a pin, and the component to call it by.
 *
 * Almost always the line that drew the element. The exception is a shared
 * wrapper: `<div>{children}</div>` drawn for five different callers is the
 * source of five elements and says which of them this is for none. What sets
 * this one apart is what was put inside it, and the build stamped that too
 * (`filledFrom`). So that line leads, and the wrapper is named beside it as the
 * place to change all five. A wrapper that draws one element identifies it
 * well enough, and stays the source.
 */
function written(pin: Pin): { source: string | null; wrapper: string | null; component: string | null } {
  const shared = (pin.sourceCount ?? 1) > 1;
  if (!pin.sourceFile || !pin.filledFrom || !shared) {
    return { source: pin.sourceFile, wrapper: null, component: pin.componentName };
  }
  const file = pin.filledFrom.replace(/:\d+$/, "");
  const author = (pin.components ?? []).find((frame) => frame.source.replace(/:\d+$/, "") === file);
  return { source: pin.filledFrom, wrapper: pin.sourceFile, component: author?.name || pin.componentName };
}
