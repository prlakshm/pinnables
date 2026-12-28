import path from "node:path";
import ts from "typescript";

/**
 * Stamp every DOM element with the file and line that wrote it.
 *
 * This is the primary source-mapping path, not a convenience. The fallback in
 * the extension walks the React fiber for `_debugSource`, which React 19
 * removed outright — so on a current React app, without this plugin, a pin can
 * name the component but cannot say where it lives. An agent handed "the
 * StatCard" has to go find it; an agent handed `src/components/StatCard.tsx:12`
 * opens the file.
 *
 * The stamp goes after an element's other attributes, so the element's own
 * location wins over one that arrived in a `{...props}` spread. Component
 * elements are stamped too: `<motion.div>`, a styled-components `<ButtonBase>`
 * or a Radix `<Tabs.Trigger>` render their DOM inside a library this plugin
 * never sees, and the props they forward are the only way that DOM can learn
 * which line of the app asked for it.
 *
 * Component definitions are tagged with their file as well. A wrapper that
 * renders `<div>{children}</div>` writes every element its callers hand it,
 * and the DOM cannot say who the caller was. React can, and the extension's
 * page helper walks React's tree and reads these tags to name each component
 * on the way up.
 *
 * Nothing inserted contains a newline except the one helper appended after the
 * last line. Columns shift, lines do not, so stack traces and breakpoints stay
 * honest without a source map.
 */

export interface PinnablesPluginOptions {
  /**
   * Stamp production builds too. Off by default: these attributes publish your
   * source tree to anyone who opens the inspector, which is a reasonable thing
   * to ship on localhost and a strange thing to ship to users.
   */
  includeProduction?: boolean;
  /** Files to transform. Defaults to .jsx and .tsx outside node_modules. */
  include?: (id: string) => boolean;
}

interface VitePluginShape {
  name: string;
  enforce?: "pre" | "post";
  apply?: "serve" | "build";
  configResolved?: (config: { command: "serve" | "build" }) => void;
  transform: (
    code: string,
    id: string,
  ) => { code: string; map: null } | null;
}

const SOURCE_ATTR = "data-pin-source";
const COMPONENT_ATTR = "data-pin-component";
/** Named in the inserted code; also how a second pass knows the file is done. */
const TAG_HELPER = "__pinnablesTag";

/**
 * React's own elements. They never become DOM, and Fragment warns about any
 * prop but `key`, so they are never stamped, under any name: `Fragment`,
 * `React.Fragment`, `R.Fragment`, or `F` after `import { Fragment as F }`.
 */
const REACT_BUILTINS = new Set(["Fragment", "Suspense", "StrictMode", "Profiler", "Activity"]);

/**
 * Where tags live: a WeakMap on the page's global, keyed by the component.
 * Nothing is added to the component itself, so nothing new shows up when its
 * keys are listed, and a wrapper that copies a component's properties onto
 * itself (hoist-non-react-statics, which styled-components, react-redux and
 * most HOC libraries use) cannot walk off with its tag. The page helper in the
 * extension reads the same map.
 */
const TAGS_KEY = "pinnables.tags";

/**
 * The project's absolute path, recorded on the page during development so a
 * pin can hand an agent paths it can open as they are. Stamps stay relative to
 * keep the DOM short; agents' file tools want absolute paths, and an agent
 * given `components/Card.tsx` tends to try `/components/Card.tsx` first. Never
 * written into a production build: it names a folder on the developer's
 * machine.
 */
const ROOT_KEY = "pinnables.root";

/**
 * Appended once per file. A function declaration, so it is hoisted above the
 * calls that use it. Only functions and React's own component objects
 * (`forwardRef`, `memo`, `lazy`, styled-components) are tagged, never a theme
 * or config object that happens to have a capitalized name. The first tag
 * wins: `const Card = registry.get("Card")` hands back a component defined
 * elsewhere and does not move it.
 */
function helperSource(projectRoot: string | undefined): string {
  const recordRoot = projectRoot
    ? `var r = Symbol.for("${ROOT_KEY}"); if (!globalThis[r]) globalThis[r] = ${JSON.stringify(projectRoot)}; `
    : "";
  return (
    `function ${TAG_HELPER}(c, s, n, w) { try { ${recordRoot}` +
    `if (typeof c === "function" || (typeof c === "object" && c !== null && "$$typeof" in c)) { ` +
    `var k = Symbol.for("${TAGS_KEY}"); var m = globalThis[k] || (globalThis[k] = new WeakMap()); ` +
    `if (!m.has(c)) m.set(c, w ? { source: s, name: n, within: w } : { source: s, name: n }); } } catch (_) {} }`
  );
}

export function pinnables(options: PinnablesPluginOptions = {}): VitePluginShape {
  const root = process.cwd();
  const include =
    options.include ?? ((id: string) => /\.[jt]sx$/.test(id) && !id.includes("node_modules"));

  // Set before the first transform. Production output never names the root:
  // Vite says so through `configResolved`, and anything else that calls
  // `transform` directly (a webpack or Turbopack loader) through NODE_ENV.
  let building = false;
  const production = () => building || process.env.NODE_ENV === "production";

  return {
    name: "pinnables",
    // Before the React plugin compiles JSX away — after it, there are no
    // elements left to stamp, only `jsx()` calls.
    enforce: "pre",
    ...(options.includeProduction ? {} : { apply: "serve" as const }),

    configResolved(config) {
      building = config.command === "build";
    },

    transform(code: string, id: string) {
      const file = id.split("?")[0];
      if (!include(file)) return null;
      const stamped = stamp(code, path.relative(root, file), production() ? undefined : root);
      return stamped === code ? null : { code: stamped, map: null };
    },
  };
}

/**
 * Stamp every element and tag every component definition in one file. With a
 * `projectRoot`, the file also records where the project lives (see ROOT_KEY).
 */
export function stamp(code: string, relativePath: string, projectRoot?: string): string {
  const source = ts.createSourceFile(
    relativePath,
    code,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    relativePath.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const inserts: Array<{ at: number; text: string }> = [];
  // Server actions are compiled into references; nothing there renders, and a
  // statement between them is one more thing for that compiler to object to.
  // A file that already holds the helper has been through here once.
  const tagDefinitions = !hasDirective(source, "use server") && !code.includes(`function ${TAG_HELPER}(`);
  const builtins = reactBuiltinNames(source);
  let tagged = 0;

  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      if (shouldStamp(tag, builtins) && !hasAttribute(node, SOURCE_ATTR)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        const component = enclosingComponent(node, source);
        inserts.push({
          // After the last attribute, so a spread before it cannot override it.
          at: node.attributes.getEnd(),
          text:
            ` ${SOURCE_ATTR}="${relativePath}:${line}"` +
            (component ? ` ${COMPONENT_ATTR}="${component}"` : ""),
        });
      }
    }
    if (tagDefinitions) {
      const names = definedComponents(node, source);
      if (names.length > 0 && isInStatementList(node)) {
        tagged += names.length;
        inserts.push({
          at: node.getEnd(),
          // A semicolon on both sides. The statement before may have left its
          // own off, and a next line that starts with `(` or `[` must not read
          // as a call on this one.
          text:
            names
              .map(
                ({ name, line, within }) =>
                  `;${TAG_HELPER}(${name}, ${JSON.stringify(`${relativePath}:${line}`)}, ${JSON.stringify(name)}` +
                  `${within ? `, ${JSON.stringify(within)}` : ""})`,
              )
              .join("") + ";",
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  if (inserts.length === 0) return code;

  // Back to front, so each insertion's offset is still valid when it is applied.
  // Equal offsets keep their visiting order.
  let out = code;
  const ordered = inserts.map((insert, index) => ({ ...insert, index }));
  for (const { at, text } of ordered.sort((a, b) => b.at - a.at || b.index - a.index)) {
    out = out.slice(0, at) + text + out.slice(at);
  }
  if (tagged > 0) out += `\n${helperSource(projectRoot)}\n`;
  return out;
}

/**
 * What gets a stamp: DOM elements, and component elements that might forward
 * it to theirs. Namespaced tags, `this.*` tags, providers, consumers and
 * React's built-ins do not.
 */
function shouldStamp(tag: string, builtins: Set<string>): boolean {
  if (tag.includes(":") || tag.startsWith("this.")) return false;
  if (builtins.has(tag)) return false;
  // `React.Fragment`, `R.Suspense`, `Ctx.Provider`: judged by the last name,
  // whatever the namespace is called in this file.
  const last = tag.slice(tag.lastIndexOf(".") + 1);
  if (tag.includes(".") && (REACT_BUILTINS.has(last) || last === "Provider" || last === "Consumer")) return false;
  return isHostElement(tag) || /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(tag);
}

/** The names this file gives React's built-ins, aliases from `import { Fragment as F }` included. */
function reactBuiltinNames(source: ts.SourceFile): Set<string> {
  const names = new Set(REACT_BUILTINS);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== "react") continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      if (REACT_BUILTINS.has((element.propertyName ?? element.name).text)) names.add(element.name.text);
    }
  }
  return names;
}

/**
 * A statement whose neighbours are statements, so one more can follow it.
 * `if (x) var Card = ...` is a statement too, but the tag after it would end
 * the `if` and strand an `else`.
 */
function isInStatementList(node: ts.Node): boolean {
  const parent = node.parent as ts.Node | undefined;
  if (!parent) return false;
  return ts.isSourceFile(parent) || ts.isBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent);
}

/**
 * Components this statement defines, by name and line: a capitalized function
 * or class declaration, or a capitalized `const` set to a function, a class, a
 * call (`forwardRef(...)`, `memo(...)`, `withTooltip(...)`) or a tagged
 * template (`styled.button\`...\``). An identifier or property access on the
 * right is an alias for a component defined elsewhere and is left alone.
 */
function definedComponents(
  node: ts.Node,
  source: ts.SourceFile,
): Array<{ name: string; line: number; within: string | null }> {
  const lineOf = (n: ts.Node) => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
  const within = definedInside(node, source);

  if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
    if ((ts.isFunctionDeclaration(node) && !node.body) || isAmbient(node)) return [];
    const name = node.name.getText(source);
    return isComponentName(name) ? [{ name, line: lineOf(node.name), within }] : [];
  }

  if (ts.isVariableStatement(node) && !isAmbient(node)) {
    const found: Array<{ name: string; line: number; within: string | null }> = [];
    for (const declaration of node.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
      const name = declaration.name.getText(source);
      if (!isComponentName(name)) continue;
      const value = unwrap(declaration.initializer);
      // A context is a capitalized call too, but it is not a component.
      if (ts.isCallExpression(value) && /(^|\.)createContext$/.test(value.expression.getText(source))) continue;
      if (
        ts.isArrowFunction(value) ||
        ts.isFunctionExpression(value) ||
        ts.isClassExpression(value) ||
        ts.isCallExpression(value) ||
        ts.isTaggedTemplateExpression(value)
      ) {
        found.push({ name, line: lineOf(declaration.name), within });
      }
    }
    return found;
  }

  return [];
}

/**
 * The named function a definition sits inside, or null at the top of a file.
 *
 * `createCard()` hands back a component called `Card`; a higher-order
 * `withTracking()` hands back `WithTracking`. The inner name is the one React
 * knows, and the outer one is the one people say and search for, so the tag
 * keeps both.
 */
function definedInside(node: ts.Node, source: ts.SourceFile): string | null {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isFunctionDeclaration(current) && current.name) return current.name.getText(source);
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      const name =
        ts.isFunctionExpression(current) && current.name ? current.name.getText(source) : assignedName(current, source);
      if (name) return name;
    }
  }
  return null;
}

/** `(x)`, `x as T`, `x satisfies T`, `x!` — the value underneath. */
function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** `declare` statements and anything inside a `declare module` emit no code. */
function isAmbient(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) return true;
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isModuleDeclaration(current)) return true;
  }
  return false;
}

function hasDirective(source: ts.SourceFile, directive: string): boolean {
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === directive) return true;
  }
  return false;
}

/** `div`, `my-widget` — anything not starting with a capital or a namespace. */
function isHostElement(tag: string): boolean {
  if (tag.includes(".")) return false;
  const first = tag[0];
  return first !== undefined && first === first.toLowerCase() && /[a-z]/.test(first);
}

function hasAttribute(
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  name: string,
): boolean {
  return node.attributes.properties.some(
    (prop) => ts.isJsxAttribute(prop) && prop.name.getText() === name,
  );
}

/**
 * The nearest enclosing thing with a capitalized name.
 *
 * Walking up rather than reading the file's default export, because one file
 * routinely holds a page component and three small ones beside it, and the pin
 * should name the one the element is actually inside.
 */
function enclosingComponent(node: ts.Node, source: ts.SourceFile): string | null {
  let current: ts.Node | undefined = node.parent;

  while (current) {
    if (ts.isFunctionDeclaration(current) && current.name) {
      const name = current.name.getText(source);
      if (isComponentName(name)) return name;
    }

    // `const Card = () => …` and `const Card = function () {…}` both land here,
    // where the name lives on the declaration rather than the function. So does
    // `const Card = forwardRef(() => …)`: without it the element gets a line
    // and no name, and a pin borrows the name of whatever is around it.
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      // `memo(function Card() {…})` says its own name.
      const own = ts.isFunctionExpression(current) && current.name ? current.name.getText(source) : null;
      const name = own && isComponentName(own) ? own : assignedName(current, source);
      if (name && isComponentName(name)) return name;
    }

    if (ts.isClassDeclaration(current) && current.name) {
      const name = current.name.getText(source);
      if (isComponentName(name)) return name;
    }

    current = current.parent;
  }
  return null;
}

/**
 * The variable a function ends up in: `const Card = () => …` directly, or
 * through the calls that wrap it, `const Card = memo(forwardRef(() => …))`.
 * A hook is not a wrapper: `useMemo(() => <p />)` hands back an element, and
 * that element belongs to the component the hook is called in. Neither is a
 * loop: `rows.map((row) => <tr />)` hands back a list.
 */
const NOT_A_WRAPPER =
  /(^|\.)(use[A-Z0-9]\w*|map|flatMap|filter|forEach|reduce|reduceRight|find|findLast|some|every|sort|toSorted|from|then|catch|finally)$/;

function assignedName(fn: ts.Node, source: ts.SourceFile): string | null {
  let value = fn;
  while (value.parent) {
    const parent = value.parent;
    if (ts.isVariableDeclaration(parent)) {
      return parent.initializer === value && ts.isIdentifier(parent.name) ? parent.name.getText(source) : null;
    }
    const wraps =
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      ts.isTypeAssertionExpression(parent) ||
      (ts.isCallExpression(parent) &&
        parent.arguments.some((argument) => argument === value) &&
        !NOT_A_WRAPPER.test(parent.expression.getText(source)));
    if (!wraps) return null;
    value = parent;
  }
  return null;
}

function isComponentName(name: string): boolean {
  return /^[A-Z]/.test(name);
}

export default pinnables;
