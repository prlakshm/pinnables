// Held-out set (bench/OVERNIGHT-PROTOCOL.md): 24 everyday UI edits on the Harbor app, written before any round 1
// result was read. Same kinds and counts as asks-U.mjs; same check/allow format (see that file's header).
const B = (t) => `[...document.querySelectorAll("#root button")].find((e) => e.textContent.trim() === ${JSON.stringify(t)})`;
const T = (sel, t) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim() === ${JSON.stringify(t)})`;
const TILE = (t) => `[...document.querySelectorAll("main article")].find((a) => a.firstElementChild?.textContent.trim() === ${JSON.stringify(t)})`;
const SEC = (t) => `[...document.querySelectorAll("main section")].find((s) => s.querySelector("h2")?.textContent.trim() === ${JSON.stringify(t)})`;
const LAYOUT = ["display", "flexDirection", "flexWrap", "flex", "gap", "gridTemplateColumns", "justifyContent", "alignItems", "minWidth", "maxWidth", "width", "margin"];
const ROLES = ["Operations Lead", "Fulfillment", "Customer Support", "Finance", "Engineering"];
const RING = (f) => `(() => { const s = cs(${f}); return (s.outlineStyle !== "none" && s.outlineColor === "rgb(79, 70, 229)") || s.borderColor === "rgb(79, 70, 229)" || s.boxShadow.includes("rgb(79, 70, 229)"); })()`;
const REVOKE = (mail) => `$$("main button").filter((b) => txt(b) === "Revoke").find((b) => { let a = b; while (a && !a.textContent.includes("@")) a = a.parentElement; return !!a && a.textContent.includes(${JSON.stringify(mail)}) && (a.textContent.match(/@/g) ?? []).length === 1; })`;
const shown = (t) => `$$("#root *").some((e) => own(e) === ${JSON.stringify(t)} && e.offsetParent !== null && cs(e).visibility !== "hidden" && parseFloat(cs(e).opacity) > 0)`;

export const ASKS = [
  // wording
  { id: "X1", kind: "wording", route: "/orders", find: B("New order"), request: "change this to Create order",
    check: async (h) => { await h.go("/orders"); return h.ev(`!!${B("Create order")} && !${B("New order")}`); },
    allow: [{ r: "/orders", is: `el.tagName === "BUTTON" && txt(el) === "New order"`, props: ["text"] }] },
  { id: "X2", kind: "wording", route: "/orders", find: `document.querySelector("main > header p")`, request: "reword this to: Every order, from checkout to delivery.",
    check: async (h) => { await h.go("/orders"); return h.ev(`txt(document.querySelector("main > header p")) === "Every order, from checkout to delivery."`); },
    allow: [{ r: "/orders", is: `el.matches("main > header p")`, props: ["text"] }] },
  { id: "X3", kind: "wording", route: "/overview", find: T("main article span", "+12.4% vs last month"), request: "say vs November instead of vs last month, on every tile on this page",
    check: async (h) => { await h.go("/overview"); return h.ev(`JSON.stringify($$("main article").map((a) => txt(a.lastElementChild))) === JSON.stringify(["+12.4% vs November", "+3.1% vs November", "-1.8% vs November", "No change"])`); },
    allow: [{ r: "/overview", is: `el.parentElement?.tagName === "ARTICLE" && el === el.parentElement.lastElementChild`, props: ["text"] }] },
  { id: "X4", kind: "wording", route: "/team", find: T("main h2", "Pending invites"), request: "rename this to Invitations",
    check: async (h) => { await h.go("/team"); return h.ev(`$$("main h2").some((e) => txt(e) === "Invitations") && !$$("main h2").some((e) => txt(e) === "Pending invites")`); },
    allow: [{ r: "/team", is: `el.tagName === "H2" && txt(el) === "Pending invites"`, props: ["text"] }] },
  { id: "X5", kind: "wording", route: "/overview", find: `document.querySelector("[role=status] > span")`, request: "change this to: Your trial ends on December 21.",
    check: async (h) => { await h.go("/overview"); return h.ev(`$$("[role=status] *").some((e) => txt(e) === "Your trial ends on December 21.") && !$$("#root *").some((e) => own(e) === "Your trial ends in 5 days.")`); },
    allow: [{ r: "/overview", is: `el.matches("[role=status] > span")`, props: ["text"] }] },
  { id: "X6", kind: "wording", route: "/orders", find: T("main th", "Customer"), request: "rename this column to Buyer",
    check: async (h) => { await h.go("/orders"); return h.ev(`JSON.stringify($$("main th").map(txt)) === JSON.stringify(["Order", "Buyer", "Status", "Total", "Date"])`); },
    allow: [{ is: `el.tagName === "TH" && txt(el) === "Customer"`, props: ["text"] }] },
  { id: "X7", kind: "wording", route: "/overview", find: T("main article span", "Revenue"), request: "rename this to Net revenue",
    check: async (h) => { await h.go("/overview"); return h.ev(`JSON.stringify($$("main article").map((a) => txt(a.firstElementChild))) === JSON.stringify(["Net revenue", "Orders", "Avg. order", "Returns"])`); },
    allow: [{ r: "/overview", is: `el.parentElement?.tagName === "ARTICLE" && el === el.parentElement.firstElementChild && txt(el) === "Revenue"`, props: ["text"] }] },
  // type
  { id: "X8", kind: "type", route: "/overview", find: `document.querySelector("main h1")`, request: "make the page titles 28px on every page",
    check: async (h) => { for (const r of ["/overview", "/orders", "/team"]) { await h.go(r); if (!(await h.ev(`cs(document.querySelector("main h1")).fontSize === "28px"`))) return false; } return true; },
    allow: [{ is: `el.matches("main h1")`, props: ["fontSize"] }] },
  { id: "X9", kind: "type", route: "/overview", find: T("main article strong", "$48,210"), request: "make the big numbers in these four tiles 30px, just on this page",
    check: async (h) => { await h.go("/overview"); return h.ev(`$$("main article").length === 4 && $$("main article").every((a) => cs(a.children[1]).fontSize === "30px")`); },
    allow: [{ r: "/overview", is: `el.parentElement?.tagName === "ARTICLE" && el.tagName === "STRONG"`, props: ["fontSize"] }] },
  { id: "X10", kind: "type", route: "/team", find: T("main article div", "Customer Support"), request: "make the role text 14px for every member",
    check: async (h) => { await h.go("/team"); return h.ev(`(() => { const r = $$("main article *").filter((e) => ${JSON.stringify(ROLES)}.includes(own(e))); return r.length === 6 && r.every((e) => cs(e).fontSize === "14px"); })()`); },
    allow: [{ r: "/team", is: `!!el.closest("main article") && ${JSON.stringify(ROLES)}.includes(own(el))`, props: ["fontSize"] }] },
  // spacing and layout
  { id: "X11", kind: "layout", route: "/orders", find: B("Export CSV"), request: "put 16px between these two buttons",
    check: async (h) => { await h.go("/orders"); return h.ev(`(() => { const a = ${B("Export CSV")}?.getBoundingClientRect(), b = ${B("New order")}?.getBoundingClientRect(); return !!a && !!b && Math.abs(b.left - a.right - 16) < 1.5 && Math.abs(a.top - b.top) < 2; })()`); },
    allow: [{ is: `el.parentElement?.matches("main > header") && el.children.length > 0 && [...el.children].every((c) => c.tagName === "BUTTON")`, props: ["gap"] },
      { r: "/orders", is: `el.tagName === "BUTTON" && ["Export CSV", "New order"].includes(txt(el))`, props: ["margin"] }] },
  { id: "X12", kind: "layout", route: "/overview", find: `document.querySelector("aside")`, request: "make the sidebar narrower, 180px wide",
    check: async (h) => { for (const r of ["/overview", "/team"]) { await h.go(r); if (!(await h.ev(`Math.abs(document.querySelector("aside").getBoundingClientRect().width - 180) < 1.5`))) return false; } return true; },
    // The pages get wider, so grids made of fractions resolve to new pixel columns; that alone is not an unasked change.
    allow: [{ is: `el.tagName === "ASIDE"`, props: ["flex", "minWidth", "maxWidth", "width"] }, { is: `getComputedStyle(el).display === "grid"`, props: ["gridTemplateColumns"] }] },
  { id: "X13", kind: "layout", route: "/overview", find: TILE("Orders"), request: "show these four tiles in two rows of two",
    check: async (h) => { await h.go("/overview"); const ok = await h.ev(`(() => { const t = $$("main article").map((e) => e.getBoundingClientRect()); const tops = [...new Set(t.map((r) => Math.round(r.top)))]; return t.length === 4 && tops.length === 2 && sameTop(t.slice(0, 2)) && sameTop(t.slice(2)) && Math.abs(t[0].left - t[2].left) < 2; })()`);
      if (!ok) return false; await h.go("/orders"); return h.ev(`$$("main article").length === 3 && sameTop($$("main article").map((e) => e.getBoundingClientRect()))`); },
    allow: [{ r: "/overview", is: `el.matches("main section[aria-label='Key numbers']")`, props: LAYOUT }, { r: "/overview", is: `el.tagName === "ARTICLE"`, props: ["flex", "minWidth", "maxWidth", "width"] }] },
  { id: "X14", kind: "layout", route: "/overview", find: SEC("Fulfillment"), request: "put the Fulfillment card below Recent orders, full width",
    check: async (h) => { await h.go("/overview"); return h.ev(`(() => { const a = ${SEC("Recent orders")}?.getBoundingClientRect(), b = ${SEC("Fulfillment")}?.getBoundingClientRect(); const m = document.querySelector("main"); const w = m.getBoundingClientRect().width - parseFloat(cs(m).paddingLeft) - parseFloat(cs(m).paddingRight); return !!a && !!b && b.top >= a.bottom - 1 && Math.abs(a.left - b.left) < 2 && a.width >= w - 2 && b.width >= w - 2; })()`); },
    allow: [{ r: "/overview", is: `el.matches("main > div") && !!el.querySelector("table")`, props: LAYOUT }, { r: "/overview", is: `el.tagName === "SECTION" && ["Recent orders", "Fulfillment"].includes(txt(el.querySelector("h2")))`, props: ["flex", "minWidth", "maxWidth", "width", "margin"] }] },
  { id: "X15", kind: "layout", route: "/overview", find: `[...document.querySelectorAll("main span")].find((e) => e.textContent.trim() === "Shipped on time").parentElement.parentElement`, request: "make the progress bars thicker, 10px tall",
    check: async (h) => { await h.go("/overview"); return h.ev(`["Packed within 24h", "Shipped on time", "Delivered without issues"].every((t) => { const l = $$("main span").find((e) => txt(e) === t); const track = l?.parentElement?.parentElement?.lastElementChild, fill = track?.firstElementChild; return !!fill && Math.abs(track.getBoundingClientRect().height - 10) < 0.6 && Math.abs(fill.getBoundingClientRect().height - 10) < 0.6; })`); },
    allow: [{ r: "/overview", is: `el.tagName === "DIV" && /height/.test(el.getAttribute("style") ?? "")`, props: ["borderRadius"] }] },
  // colour and show/hide
  { id: "X16", kind: "colour", route: "/orders", find: `${TILE("Delayed")}.querySelector("strong")`, request: "make just this number red #b91c1c",
    check: async (h) => { await h.go("/orders"); return h.ev(`cs(${TILE("Delayed")}.children[1]).color === "rgb(185, 28, 28)"`); },
    allow: [{ r: "/orders", is: `el.tagName === "STRONG" && txt(el.parentElement?.firstElementChild) === "Delayed"`, props: ["color"] }] },
  { id: "X17", kind: "colour", route: "/overview", find: T("aside span", "v2.4"), request: "hide the version number",
    check: async (h) => { for (const r of ["/overview", "/team"]) { await h.go(r); if (await h.ev(shown("v2.4"))) return false; if (!(await h.ev(shown("Help center")))) return false; } return true; },
    allow: [{ is: `own(el) === "v2.4" && !!el.closest("aside")`, props: ["*"] }, { is: `!!el.closest("aside") && [...el.children].some((c) => own(c) === "v2.4")`, props: ["justifyContent", "display"] }] },
  // small interactions
  { id: "X18", kind: "interaction", route: "/overview", find: `[...document.querySelectorAll("aside a")].find((e) => e.textContent.trim() === "Orders")`, request: "make the sidebar links bold on hover",
    check: async (h) => { await h.go("/overview"); for (const t of ["Orders", "Team"]) { const L = `$$("aside a").find((e) => txt(e) === ${JSON.stringify(t)})`; const before = await h.ev(`parseInt(cs(${L}).fontWeight)`); await h.hover(L); const after = await h.ev(`parseInt(cs(${L}).fontWeight)`); if (!(before < 600 && after >= 600)) return false; } return true; },
    allow: [] },
  { id: "X19", kind: "interaction", route: "/team", find: T("main a", "maya@harbor.app"), request: "underline the email links on hover",
    check: async (h) => { await h.go("/team"); for (const m of ["maya@harbor.app", "omar@harbor.app"]) { const E = `$$("main a").find((e) => txt(e) === ${JSON.stringify(m)})`; const before = await h.ev(`cs(${E}).textDecorationLine`); await h.hover(E); const after = await h.ev(`cs(${E}).textDecorationLine`); if (typeof before !== "string" || before.includes("underline") || typeof after !== "string" || !after.includes("underline")) return false; } return true; },
    allow: [] },
  { id: "X20", kind: "interaction", route: "/orders", find: `document.querySelector("main input")`, request: "show an indigo ring #4f46e5 around the search box and the status menu when they're focused",
    check: async (h) => { await h.go("/orders"); for (const f of [`document.querySelector("main input")`, `document.querySelector("main select")`]) { if (await h.ev(RING(f))) return false; await h.focus(f); if (!(await h.ev(RING(f)))) return false; } return true; },
    allow: [] },
  { id: "X21", kind: "interaction", route: "/team", find: `[...document.querySelectorAll("main article")].find((e) => e.textContent.includes("Priya Patel"))`, request: "lift the member cards a little on hover with a soft shadow",
    check: async (h) => { await h.go("/team"); for (const i of [0, 5]) { const C = `$$("main article")[${i}]`; const before = await h.ev(`cs(${C}).boxShadow`); await h.hover(C); const after = await h.ev(`cs(${C}).boxShadow`); if (before !== "none" || !after || after === "none") return false; } return true; },
    allow: [] },
  { id: "X22", kind: "interaction", route: "/overview", find: T("main h2", "Fulfillment"), request: "add a small gray This month label on the right side of this heading",
    check: async (h) => { await h.go("/overview"); return h.ev(`(() => { const l = $$("#root *").find((e) => own(e) === "This month"); const hd = $$("main h2").find((e) => txt(e) === "Fulfillment"); const card = ${SEC("Fulfillment")}; if (!l || !hd || !card) return false; const a = l.getBoundingClientRect(), b = hd.getBoundingClientRect(), c = card.getBoundingClientRect(); const m = cs(l).color.match(/[\\d.]+/g).map(Number).slice(0, 3); const L = lum(cs(l).color); return Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 6 && a.left > b.right && a.right > c.right - 48 && a.right <= c.right && Math.max(...m) - Math.min(...m) < 30 && L > 0.2 && L < 0.85; })()`); },
    allow: [{ r: "/overview", is: `el.tagName === "H2" && txt(el) === "Fulfillment"`, props: ["margin", "display", "justifyContent", "alignItems", "flex", "minWidth"] },
      { r: "/overview", is: `el.firstElementChild?.tagName === "H2" && txt(el.firstElementChild) === "Fulfillment"`, props: ["display", "justifyContent", "alignItems", "gap"] }] },
  // bigger UI changes
  { id: "X23", kind: "bigger", route: "/orders", find: `document.querySelector("main select")`, request: "make this status menu filter the orders table",
    check: async (h) => { await h.go("/orders"); const ids = `JSON.stringify($$("main tbody tr").filter((r) => r.offsetParent !== null).map((r) => txt(r.firstElementChild)))`; const all = JSON.stringify(["#1042", "#1041", "#1040", "#1039", "#1038", "#1037", "#1036", "#1035"]);
      if ((await h.ev(ids)) !== all) return false; await h.select(`document.querySelector("main select")`, "Shipped"); if ((await h.ev(ids)) !== JSON.stringify(["#1041", "#1037"])) return false;
      await h.select(`document.querySelector("main select")`, "Cancelled"); if ((await h.ev(ids)) !== JSON.stringify(["#1039"])) return false;
      await h.select(`document.querySelector("main select")`, "All statuses"); return (await h.ev(ids)) === all; },
    allow: [{ r: "/orders", is: `!!el.closest("table") || el.tagName === "SELECT" || el.tagName === "OPTION"`, props: ["*"] }] },
  { id: "X24", kind: "bigger", route: "/team", find: `[...[...document.querySelectorAll("main li")].find((e) => e.textContent.includes("alex@studio.co")).querySelectorAll("button")].find((b) => b.textContent.trim() === "Revoke")`, request: "when I click Revoke, remove that invite from the list",
    check: async (h) => { await h.go("/team"); if (!(await h.ev(`${shown("alex@studio.co")} && ${shown("jamie@northwind.io")}`))) return false; await h.click(REVOKE("alex@studio.co"));
      return h.ev(`!${shown("alex@studio.co")} && ${shown("jamie@northwind.io")} && !!${REVOKE("jamie@northwind.io")} && $$("main article").length === 6`); },
    allow: [{ r: "/team", is: `!!el.closest("main ul")`, props: ["*"] }] },
];
const sameTop = (rs) => rs.length > 0 && rs.every((r) => Math.abs(r.top - rs[0].top) < 2);
export const HELPERS = `window.$$ = (s) => [...document.querySelectorAll(s)]; window.txt = (e) => (e?.textContent ?? "").trim(); window.cs = (e) => getComputedStyle(e);
window.own = (e) => [...(e?.childNodes ?? [])].filter((n) => n.nodeType === 3).map((n) => n.data).join("").trim();
window.sameTop = ${sameTop.toString()};
window.hit = (sel, t) => { const c = $$(sel).filter((e) => txt(e).includes(t)); return c.find((e) => !c.some((d) => d !== e && e.contains(d))) ?? null; };
window.lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); if (m.length > 3 && m[3] === 0) return 1; return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };`;
