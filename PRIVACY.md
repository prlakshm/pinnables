# Pinnables privacy policy

Effective January 1, 2027

Pinnables is a Chrome extension that lets you pin parts of a web page, describe a change, and send it to a coding agent on your computer. The people who make Pinnables never receive your data. There is no Pinnables server, no account, no analytics, and no ads.

## What Pinnables saves

When you pin something, Pinnables saves:

- a screenshot of what you pinned
- the page's address
- the element's text, HTML, styles, and component and file names
- your notes and drawings

Pinnables saves this only when you pin, draw, or send. It does not record your browsing. It does look at the address of your open tabs, to put each pin on the right page.

Password fields are covered in screenshots. To cover something else on your own site, add `data-pin-redact` to it. Anything else visible in the area you pin is included, so check what's on screen first.

## Where it goes

1. **Your browser.** Pins stay in Chrome's local storage until you send them.
2. **Your computer.** When you send, Pinnables passes the pins to its companion program on the same computer, at `127.0.0.1`. The companion saves a copy in the `.pinnables` folder in your home folder.
3. **The coding agent you chose.** Claude Code, Codex, or Cursor then receives the pins and your request, and can read your project's files. That agent sends data to its own provider (Anthropic, OpenAI, or Cursor) under that provider's privacy policy and your settings there.

Pinnables sends your data nowhere else. It is never sold, used for ads, used to judge credit, or read by the people who make Pinnables.

## Site access

Chrome asks you to allow access to all sites when you first press Capture. Chrome requires that level of access to take a screenshot as you move between pages. You can remove it at any time in Chrome's extension settings.

## Deleting your data

- Remove a pin, or press **Clear all**, to take pins off your board. The last cleared board is kept so you can undo.
- Uninstall the extension to delete everything it saved in Chrome.
- Delete the `.pinnables` folder in your home folder to remove the copies on your computer.
- For data your coding agent sent to its provider, use that provider's own controls.

## Limited Use

Pinnables' use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Changes and questions

Changes to this policy will be posted on this page with a new date. Questions? [Open an issue](https://github.com/prlakshm/pinnables/issues). Issues are public, so leave out anything private.
