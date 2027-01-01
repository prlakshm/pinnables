# Pinnables

**Annotate local web apps and tell your coding agent what to change. All in your browser. No switching tabs.**

[![A title on a page is clicked, and the request "Make this bigger" goes to the code. A line hunts through a wall of files, then pulls straight to the one right file, marked with a pin](demos/public/00-from-page-to-code.gif)](https://github.com/prlakshm/pinnables/raw/main/demos/public/00-from-page-to-code.mp4)

Without a pin, the agent hunts through files. With one, it goes straight to the right line.

Click a component on your own site, describe the change, and Cursor, Claude Code, or Codex changes it. Edits land in your local source files, and your dev server hot-reloads so you watch it happen.

What makes it different: you can pin components **across different pages** and describe how they relate. "These three cards should match" is one instruction. "Make this match that" is another.

## Demos

Pin something, describe the change, watch it land:

[![Pinning a component, describing a change, and watching it land](demos/public/01-overview.gif)](https://github.com/prlakshm/pinnables/raw/main/demos/public/01-overview.mp4)

Relating components that live on different pages:

[![Relating components across different pages](demos/public/02-cross-page-relationships.gif)](https://github.com/prlakshm/pinnables/raw/main/demos/public/02-cross-page-relationships.mp4)

Version keys, for flipping between what the agent tried:

[![Flipping between versions the agent produced](demos/public/03-version-rail.gif)](https://github.com/prlakshm/pinnables/raw/main/demos/public/03-version-rail.mp4)

## Install

You need [Node](https://nodejs.org) 22.13 or newer, Chrome, and Claude Code, Codex or Cursor. Check your Node:

```bash
node --version
```

<!-- Once the Chrome Web Store listing is live, step 1 becomes a link to it. -->
**1. Add the Chrome extension.** Build it from this repo:

```bash
git clone https://github.com/prlakshm/pinnables.git
cd pinnables
npm install
npm run build
```

Then load it into Chrome:

1. Go to `chrome://extensions`
2. Turn on **Developer mode** (toggle, top right)
3. Click **Load unpacked**
4. Select the `packages/extension/dist` folder inside the repo

**2. Add Pinnables to your agent.** In your app's folder, not the Pinnables one, run:

```bash
npx pinnables setup
```

It adds Pinnables to Claude Code or Codex, whichever you have. Using Cursor? Run `npx pinnables setup cursor` instead. The first run downloads the agent libraries, so it can take a minute.

**3. Help it find the exact file.** If your app uses React with Vite or Next.js, add the [file plugin](#help-agents-know-which-file-a-component-lives-in). Without it, the agent has to guess.

That's it. Open your agent in your app's folder and Pinnables starts with it. Close the agent and Pinnables stops.

Everything stays on your machine. The only thing that leaves is the prompt going to whichever agent you picked. See the [privacy policy](PRIVACY.md).

### Run from source

Working on Pinnables itself? Build it and load the extension as in step 1, but skip `npx pinnables setup` and start the service by hand.

Start the local service, pointed at the app you want to edit. Use the absolute path to that app, not to Pinnables:

```bash
PINNABLES_PROJECT_DIR=/absolute/path/to/your-app npm run dev:service
```

You should see:

```
pinnables service on http://127.0.0.1:4573
Cursor on composer-2.5: edits /absolute/path/to/your-app
```

Check it is up from another terminal:

```bash
curl http://127.0.0.1:4573/health
```

The service only answers the first extension that talks to it. Loaded the extension from a different folder? Delete `~/.pinnables/extension.json`, then restart the service.

## How to use

Open your app, click the **Pinnables** toolbar icon, and press **Capture**. Hovering now highlights components instead of clicking through.

**1. Pin something.** Click a component. A box opens with a text field.


| Type             | Press     | Result                                |
| ---------------- | --------- | ------------------------------------- |
| A live change    | **Enter** | Sent to your agent now                |
| A stashed change | **⌘↵**    | Saved to the board to send later      |
| Stash empty| **⌘↵**    | Saves pin, so you can come back to it |


So `Enter` means "do this" and `⌘↵` means "remember this".

Toolbar tools are keys. They do not fire while you are typing in the annotation box or a page field.

| Key | Tool |
|---|---|
| `V` | Browse the page |
| `P` | Pin an element |
| `D` | Draw on a pin |
| `E` | Erase a whole stroke |


**2. Pin across pages.** Switch to **Browse the page** (`V`) in the toolbar, navigate anywhere, and pin again. Earlier pins stay on the board. **Shift-click** several to write one message for all of them.

**3. Draw arrows and boxes for quick relationships.** The pencil mode (`D`) sketches directly on the page, and the drawing goes to the agent as a snapshot.

**4. Send Board.** Press **Send to agent**. The panel holds on *Sending…* until the agent actually starts. If a send is already running, the next one queues automatically.

**5. Undo or compare with version keys.** Every finished send is saved. Press **⌥1**, **⌥2** and so on to flip between what the agent tried, or back to how it was. Versions reset when you commit.

## Connect an agent

Setup picks for you. Running from source? Pick with the command you start the service with. Nothing else changes.

**Cursor** needs an API key from [Cursor → Integrations](https://cursor.com/dashboard/integrations):

```bash
CURSOR_API_KEY=your-key-here PINNABLES_PROJECT_DIR=/absolute/path/to/your-app npm run dev:service
```

**Claude Code** needs the `claude` CLI signed in:

```bash
npm install -g @anthropic-ai/claude-code
claude login
PINNABLES_PROJECT_DIR=/absolute/path/to/your-app npm run dev:service:claude
```

**Codex** needs the `codex` CLI signed in:

```bash
npm install -g @openai/codex
codex login
PINNABLES_PROJECT_DIR=/absolute/path/to/your-app npm run dev:service:codex
```

If the CLI already works in your terminal, Pinnables works. All three edit files locally, so your dev server hot-reloads either way, and follow-up sends continue the same conversation.

Pick a model on the same line, for any of the three. Optional; leave it off and each agent uses its own default:

```bash
PINNABLES_MODEL=claude-opus-5 PINNABLES_PROJECT_DIR=/absolute/path/to/your-app npm run dev:service:claude
```


| Variable                                         | What it does                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| `PINNABLES_PROJECT_DIR`                          | The repo to edit. Required unless you start the service from inside it |
| `PINNABLES_MODEL`                                | Model for whichever agent is running                                   |
| `PINNABLES_SEND_IMAGES=1`                        | Always attach screenshots. Automatic when you use the draw tool        |
| `PINNABLES_CLAUDE_PATH` · `PINNABLES_CODEX_PATH` | Full path to the CLI, if it isn't on the service's PATH                |
| `PINNABLES_AUTOSTART=0`                          | Your agent won't start the service, for when you run it yourself        |


If a send fails saying the agent isn't installed, that last pair is usually why. Find the path with `which claude` or `which codex` and pass it in.

## Help agents know which file a component lives in

Add the Vite plugin to the app you're editing. Without it an agent knows which component you clicked but not which file it lives in. The agent has to guess, which might be unreliable.

The plugin is not on npm. Install it from your copy of Pinnables, after `npm run build`. Run this inside the app you're editing:

```bash
npm install -D /absolute/path/to/pinnables/packages/vite-plugin
```

Then add it to your Vite config, before `react()`:

```js
// vite.config.js
import react from "@vitejs/plugin-react";
import { pinnables } from "@pinnables/vite-plugin";

export default { plugins: [pinnables(), react()] };
```

Dev only by default, since it publishes your file layout to anyone with an inspector.

### Using Next.js

Next.js does not run Vite plugins, so the same tagging also comes as a loader. Install the package the same way, then add it for Turbopack, webpack, or both.

```js
// next.config.js
const loader = "@pinnables/vite-plugin/loader";

module.exports = {
  turbopack: {
    rules: {
      "*.tsx": { loaders: [loader] },
      "*.jsx": { loaders: [loader] },
    },
  },
  webpack(config) {
    config.module.rules.push({ test: /\.[jt]sx$/, exclude: /node_modules/, enforce: "pre", use: [loader] });
    return config;
  },
};
```

It is dev only too, and it never touches `node_modules`.

## Allow the agent to retrieve boards

Adds an MCP server with four tools, so your agent can pull a board and mark pins done instead of only receiving them. `npx pinnables setup` already adds it. Running from source, add it yourself in `.mcp.json` for Claude Code, `.cursor/mcp.json` for Cursor, or `~/.codex/config.toml` for Codex:

```json
{
  "mcpServers": {
    "pinnables": {
      "command": "node",
      "args": ["/absolute/path/to/pinnables/packages/mcp-server/dist/index.js"]
    }
  }
}
```

Once it's added, opening your agent in your app starts the local service too.

Then ask it: *"Load Pinnables board dashboard-cards and implement it."*

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Design and architecture notes live in [docs/internal](docs/internal).

## License

MIT. See [LICENSE](LICENSE).