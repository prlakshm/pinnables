import path = require("node:path");

/**
 * The same stamping as the Vite plugin, as a loader, for bundlers that do not
 * run Vite plugins: webpack and Turbopack, which is to say Next.js.
 *
 * CommonJS on purpose. Both bundlers `require` their loaders, and the package
 * is an ES module, so this one file is built as `.cjs` and reaches the plugin
 * with `import()`.
 *
 * It keeps the plugin's promises. Development only unless `includeProduction`
 * is set, because the stamps publish the source tree. Production output never
 * names the project's folder, asked for or not. Nothing in node_modules is
 * touched, whatever the bundler's rule matched.
 */

interface LoaderOptions {
  /** Stamp production builds too. See `PinnablesPluginOptions`. */
  includeProduction?: boolean;
}

/** The part of a webpack or Turbopack loader context this needs. */
interface LoaderContext {
  resourcePath: string;
  async(): (error: Error | null, code?: string, map?: unknown) => void;
  /** webpack 5 and Turbopack. */
  getOptions?: () => LoaderOptions | undefined;
  /** webpack 4 hands options here; a string when they came as a query. */
  query?: LoaderOptions | string;
  /** webpack says which kind of build this is; Turbopack leaves it to NODE_ENV. */
  mode?: string;
}

function optionsOf(context: LoaderContext): LoaderOptions {
  if (typeof context.getOptions === "function") return context.getOptions() ?? {};
  return typeof context.query === "object" && context.query !== null ? context.query : {};
}

function pinnablesLoader(this: LoaderContext, code: string, map?: unknown): void {
  const done = this.async();
  const file = this.resourcePath;
  const production = this.mode === "production" || process.env.NODE_ENV === "production";

  if (
    !/\.[jt]sx$/.test(file) ||
    file.includes("node_modules") ||
    (production && !optionsOf(this).includeProduction)
  ) {
    done(null, code, map);
    return;
  }

  // Where the bundler was started is the project, as it is for the Vite plugin.
  const root = process.cwd();
  import("./index.js").then(({ stamp }) => {
    // Lines do not move, so the map that came in still fits what goes out.
    done(null, stamp(code, path.relative(root, file), production ? undefined : root), map);
  }, done);
}

export = pinnablesLoader;
