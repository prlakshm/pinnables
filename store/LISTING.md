# Chrome Web Store listing

Copy each block into the matching field at [the developer dashboard](https://chrome.google.com/webstore/devconsole).

Upload: `store/pinnables-1.0.0.zip`. To rebuild it, run `npm run package:store`. Every later upload needs a higher `version` in `packages/extension/manifest.json`.

## Store listing tab

The name and short summary come from the manifest.

**Description**

```
Pinnables lets you click anything in your web app, say what to change, and have your coding agent edit the code.

Without a pin, your agent has to hunt through files to work out which button or card you mean. A pin shows it the exact element, and with the optional file plugin, the exact file.

WHAT YOU CAN DO
• Click an element, type a change, and press Enter to send it
• Select several elements and describe one change for all of them
• Connect elements on different pages, so "make this match that" is one request
• Choose exactly what should match: size, spacing, color, border, and more
• Draw on the page when pointing is easier than typing
• Save changes to a board and send them together
• Switch between versions of each change, or put things back

WHAT YOU NEED
Pinnables works with a coding agent you already use: Claude Code, Codex, or Cursor. You also need Node 22.13 or newer and your app's code on your computer.

1. Add this extension.
2. In your app's folder, run: npx pinnables setup
   For Cursor, run: npx pinnables setup cursor
3. Open your agent in that folder, open your app in Chrome, and click the Pinnables icon.

Your agent may charge for its own use.

PRIVACY
There is no Pinnables account, server, or tracking. Pins stay on your computer until you send them to your agent. Chrome asks for access to all sites when you first press Capture, because it requires that to take screenshots as you move between pages.

Free and open source: https://github.com/prlakshm/pinnables
```

- **Category:** Developer Tools
- **Language:** English
- **Store icon:** `packages/extension/public/icons/icon-128.png`
- **Screenshots:** the four `screenshot-` files in `store/images`, in number order
- **Small promo tile:** `store/images/promo-small-440x280.png`
- **Marquee promo tile:** `store/images/promo-marquee-1400x560.png`
- **Homepage URL:** `https://github.com/prlakshm/pinnables`
- **Support URL:** `https://github.com/prlakshm/pinnables/issues`
- **Mature content:** No

## Privacy tab

**Single purpose**

```
Lets a developer pin elements on a web page, describe a change, and send it to the coding agent running on their own computer.
```

**storage**

```
Saves the user's pins, notes, drawings, and screenshots in the browser until they send or remove them.
```

**unlimitedStorage**

```
Pins include screenshots, which can pass the default storage limit on a large board.
```

**sidePanel**

```
Shows the user's board of pins beside the page they are working on.
```

**scripting**

```
Adds the pinning toolbar to a page that was already open when the user turned on Capture, and reads which component and source file a pinned element belongs to. All code is included in the extension.
```

**activeTab**

```
Lets the keyboard shortcut and toolbar icon start Capture on the current page.
```

**tabs**

```
Pins belong to pages. The extension reads tab addresses to match pins to the right page, return to a pin's page, and check that the tab has not changed before taking a screenshot. It does not keep a browsing history.
```

**Host permissions**

```
The extension only runs by default on local development addresses (localhost, 127.0.0.1, and [::1]). Access to all sites is optional and is requested when the user presses Capture. Chrome's captureVisibleTab needs <all_urls> or activeTab, and activeTab ends when the user moves to another site, so it cannot support pinning across pages. Screenshots are taken only for elements the user pins or draws on, and for the edited version of a pinned element.
```

**Remote code:** No, I am not using remote code.

**Data usage:** check these two.

- **Website content:** pins save screenshots, text, and HTML
- **Web history:** pins save the address of the page they are on

Then check all three certifications. They match what the code does: data is not sold, is used only for the purpose above, and is not used for credit decisions.

**Privacy policy URL** (works once `PRIVACY.md` is on GitHub's main branch)

```
https://github.com/prlakshm/pinnables/blob/main/PRIVACY.md
```

## Distribution tab

- **Payments:** Free
- **Visibility:** Public
- **Regions:** All regions

## Test instructions tab

```
No account or login is needed to test pinning.

1. Open any http or https page.
2. Click the Pinnables toolbar icon to open the side panel.
3. Press Capture and allow site access when Chrome asks.
4. Click any element on the page. It is pinned and a text box opens.
5. Type a change and press Cmd+Enter (Ctrl+Enter on Windows) to save it to the board. The pin appears in the side panel.

Sending to an agent needs the free companion program and a coding agent (Claude Code, Codex, or Cursor) on the same computer. In a web project's folder, run "npx pinnables setup", then open the agent there. The extension talks to the companion only at http://127.0.0.1:4573. Without it, the panel explains that the local service is offline, and pins stay in the browser.
```

## After it is live

- Point step 1 of the README at the store listing.
- Already using the unpacked version on this computer? The companion trusts the first extension it meets. Remove the unpacked one, delete `~/.pinnables/extension.json`, and restart your agent.
