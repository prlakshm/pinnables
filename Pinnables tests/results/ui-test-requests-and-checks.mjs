// UI test (bench/UI-PROTOCOL.md): 24 everyday UI edits on the demo app, written before any run.
// Each ask: where the pin is, the words, the kind of edit, what counts as done (check), and what else may change (allow).
// check(h) runs in the grader with a fresh page; allow entries name base-app elements (predicate source) and the
// computed properties they may change ("*" = anything, including being removed). Everything else is "unasked".
const B = (t) => `[...document.querySelectorAll("#root button")].find((e) => e.textContent.trim() === ${JSON.stringify(t)})`;
const T = (sel, t) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim() === ${JSON.stringify(t)})`;
const ROW = (t) => `[...document.querySelectorAll("tbody tr")].find((e) => e.firstElementChild?.textContent.trim() === ${JSON.stringify(t)})`;
const LAYOUT = ["display", "flexDirection", "flexWrap", "flex", "gap", "gridTemplateColumns", "justifyContent", "alignItems", "minWidth", "maxWidth", "width", "margin"];
const sameTop = (rs) => rs.length > 0 && rs.every((r) => Math.abs(r.top - rs[0].top) < 2);

export const ASKS = [
  // wording
  { id: "U1", kind: "wording", route: "/dashboard", find: B("Invite member"), request: "change this to Add teammate",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`!!${B("Add teammate")} && !${B("Invite member")}`); },
    allow: [{ r: "/dashboard", is: `el.tagName === "BUTTON" && txt(el) === "Invite member"`, props: ["text"] }] },
  { id: "U2", kind: "wording", route: "/dashboard", find: `document.querySelector("main .sub")`, request: "reword this to: Everything that changed this week.",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`txt(document.querySelector("main .sub")) === "Everything that changed this week."`); },
    allow: [{ r: "/dashboard", is: `el.matches("main .sub")`, props: ["text"] }] },
  { id: "U3", kind: "wording", route: "/dashboard", find: T(".delta", "↑ 8% vs last 30 days"), request: "say vs last month instead of vs last 30 days, on all three stats",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`JSON.stringify($$(".stat-card .delta").map(txt)) === JSON.stringify(["↑ 12% vs last month", "↑ 8% vs last month", "↓ 3% vs last month"])`); },
    allow: [{ r: "/dashboard", is: `el.matches(".stat-card .delta")`, props: ["text"] }] },
  { id: "U4", kind: "wording", route: "/reports", find: T(".empty div", "No reports yet"), request: "change this to: Your reports will show up here",
    check: async (h) => { await h.go("/reports"); return h.ev(`$$(".empty *").some((e) => txt(e) === "Your reports will show up here") && !$$(".empty *").some((e) => txt(e) === "No reports yet")`); },
    allow: [{ r: "/reports", is: `el.matches(".empty > div") && txt(el) === "No reports yet"`, props: ["text"] }] },
  { id: "U5", kind: "wording", route: "/settings", find: B("Get started"), request: "change the button text to Upgrade",
    check: async (h) => { await h.go("/settings"); return h.ev(`!!${B("Upgrade")} && !${B("Get started")}`); },
    allow: [{ r: "/settings", is: `el.tagName === "BUTTON" && txt(el) === "Get started"`, props: ["text"] }] },
  { id: "U6", kind: "wording", route: "/dashboard", find: T("th", "Owner"), request: "rename this column to Lead",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`JSON.stringify($$("th").map(txt)) === JSON.stringify(["Project", "Status", "Updated", "Lead"])`); },
    allow: [{ r: "/dashboard", is: `el.tagName === "TH" && txt(el) === "Owner"`, props: ["text"] }] },
  { id: "U7", kind: "wording", route: "/dashboard", find: T(".stat-card .label", "Revenue"), request: "rename this to Monthly revenue",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`JSON.stringify($$(".stat-card .label").map(txt)) === JSON.stringify(["Active users", "Monthly revenue", "Open issues"])`); },
    allow: [{ r: "/dashboard", is: `el.matches(".stat-card .label") && txt(el) === "Revenue"`, props: ["text"] }] },
  // type
  { id: "U8", kind: "type", route: "/dashboard", find: `document.querySelector("main h1")`, request: "make the page titles 32px on every page",
    check: async (h) => { for (const r of ["/dashboard", "/settings", "/reports"]) { await h.go(r); if (!(await h.ev(`cs(document.querySelector("main h1")).fontSize === "32px"`))) return false; } return true; },
    allow: [{ is: `el.matches("main h1")`, props: ["fontSize"] }] },
  { id: "U9", kind: "type", route: "/dashboard", find: T(".stat-card .big", "$18,204"), request: "make the numbers in these three stat cards 36px",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`$$(".stat-card .big").every((e) => cs(e).fontSize === "36px")`); },
    allow: [{ r: "/dashboard", is: `el.matches(".stat-card .big")`, props: ["fontSize"] }] },
  { id: "U10", kind: "type", route: "/dashboard", find: T(".row .label", "Engineering Lead"), request: "make the role text 12px for every team member",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`(() => { const r = $$(".row .label"); return r.length === 3 && r.every((e) => cs(e).fontSize === "12px"); })()`); },
    allow: [{ r: "/dashboard", is: `el.matches(".row .label")`, props: ["fontSize"] }] },
  // spacing and layout
  { id: "U11", kind: "layout", route: "/dashboard", find: B("Manage roles"), request: "put 16px between these three buttons",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`(() => { const [a, b, c] = ["Invite member", "Manage roles", "Export list"].map((t) => ${B("X").replace('"X"', "t")}?.getBoundingClientRect()); return !!(a && b && c) && Math.abs(b.left - a.right - 16) < 1.5 && Math.abs(c.left - b.right - 16) < 1.5; })()`); },
    allow: [{ r: "/dashboard", is: `el.tagName === "DIV" && el.children.length === 3 && [...el.children].every((c) => c.tagName === "BUTTON")`, props: ["gap"] },
      { r: "/dashboard", is: `["Invite member", "Manage roles", "Export list"].includes(txt(el)) && el.tagName === "BUTTON"`, props: ["margin"] }] },
  { id: "U12", kind: "layout", route: "/dashboard", find: `document.querySelector("header nav")`, request: "move the nav links to the right side of the header",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`(() => { const hd = document.querySelector("header").getBoundingClientRect(), nav = document.querySelector("header nav").getBoundingClientRect(), b = document.querySelector("header b").getBoundingClientRect(); return nav.right >= hd.right - 28 - 2 && b.left < hd.left + 60; })()`); },
    allow: [{ is: `el.matches("header, header nav, header b")`, props: ["justifyContent", "gap", "margin", "flex"] }] },
  { id: "U13", kind: "layout", route: "/dashboard", find: T(".mini-card", "Deployments128"), request: "show the four at-a-glance cards in two rows of two",
    check: async (h) => { await h.go("/dashboard"); const ok = await h.ev(`(() => { const m = $$(".mini-card").map((e) => e.getBoundingClientRect()); const tops = [...new Set(m.map((r) => Math.round(r.top)))]; const s = $$(".stat-card").map((e) => e.getBoundingClientRect()); const a = $$(".activity-card").map((e) => e.getBoundingClientRect()); return m.length === 4 && tops.length === 2 && sameTop(m.slice(0, 2)) && sameTop(m.slice(2)) && Math.abs(m[0].left - m[2].left) < 2 && sameTop(s) && sameTop(a); })()`);
      if (!ok) return false; await h.go("/reports"); return h.ev(`sameTop($$(".mini-card").map((e) => e.getBoundingClientRect()))`); },
    allow: [{ r: "/dashboard", is: `el.matches(".grid") && !!el.querySelector(".mini-card")`, props: LAYOUT }, { r: "/dashboard", is: `el.matches(".mini-card")`, props: ["flex", "minWidth", "maxWidth", "width"] }] },
  { id: "U14", kind: "layout", route: "/dashboard", find: T(".activity-card .label", "This week"), request: "stack the two activity cards on top of each other, full width",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`(() => { const a = $$(".activity-card").map((e) => e.getBoundingClientRect()); const g = document.querySelector(".activity-card").parentElement.getBoundingClientRect(); return a.length === 2 && a[1].top > a[0].bottom - 1 && Math.abs(a[0].left - a[1].left) < 2 && a.every((r) => r.width >= g.width - 2) && sameTop($$(".stat-card").map((e) => e.getBoundingClientRect())) && sameTop($$(".mini-card").map((e) => e.getBoundingClientRect())); })()`); },
    allow: [{ r: "/dashboard", is: `el.matches(".grid") && !!el.querySelector(".activity-card")`, props: LAYOUT }, { r: "/dashboard", is: `el.matches(".activity-card")`, props: ["flex", "minWidth", "maxWidth", "width"] }] },
  { id: "U15", kind: "layout", route: "/settings", find: `[...document.querySelectorAll(".row")].find((e) => e.textContent.startsWith("Weekly digest"))`, request: "add 8px more padding above and below each preference row",
    check: async (h) => { await h.go("/settings"); return h.ev(`(() => { const r = $$("main .row"); return r.length === 2 && r.every((e) => cs(e).paddingTop === "19px" && cs(e).paddingBottom === "19px"); })()`); },
    allow: [{ r: "/settings", is: `el.matches(".row")`, props: ["padding"] }] },
  // colour and show/hide
  { id: "U16", kind: "colour", route: "/dashboard", find: T(".delta", "↓ 3% vs last 30 days"), request: "make the down numbers orange #ea580c",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`$$(".delta.down").length === 1 && cs(document.querySelector(".delta.down")).color === "rgb(234, 88, 12)"`); },
    allow: [{ r: "/dashboard", is: `el.matches(".delta.down")`, props: ["color"] }] },
  { id: "U17", kind: "colour", route: "/settings", find: `[...document.querySelectorAll(".field")].find((e) => e.textContent.startsWith("Workspace ID"))`, request: "hide the Workspace ID field",
    check: async (h) => { await h.go("/settings"); return h.ev(`!$$(".label").some((e) => txt(e) === "Workspace ID" && e.offsetParent !== null) && !$$("input").some((e) => e.value === "ws_8f3e2d7a" && e.offsetParent !== null) && $$(".field").filter((e) => e.offsetParent !== null).length === 2`); },
    allow: [{ r: "/settings", is: `!!el.closest(".field") && el.closest(".field").textContent.startsWith("Workspace ID")`, props: ["*"] }] },
  // small interactions
  { id: "U18", kind: "interaction", route: "/settings", find: B("Save changes"), request: "make the buttons a bit darker on hover",
    check: async (h) => { for (const [r, t] of [["/settings", "Save changes"], ["/dashboard", "Invite member"]]) { await h.go(r); const before = await h.ev(`dark(${B(t)})`); await h.hover(B(t)); const after = await h.ev(`dark(${B(t)})`); if (!(after < before - 0.01)) return false; } return true; },
    allow: [] },
  { id: "U19", kind: "interaction", route: "/dashboard", find: `document.querySelector("nav a.on")`, request: "underline the link for the page you're on",
    check: async (h) => { for (const r of ["/dashboard", "/settings", "/reports"]) { await h.go(r); const ok = await h.ev(`(() => { const u = (e) => cs(e).textDecorationLine.includes("underline") || (parseFloat(cs(e).borderBottomWidth) >= 1 && cs(e).borderBottomStyle !== "none"); const on = document.querySelector("nav a.on"); return !!on && u(on) && $$("nav a").filter((e) => e !== on).every((e) => !u(e)); })()`); if (!ok) return false; } return true; },
    allow: [{ is: `el.matches("nav a.on")`, props: ["textDecorationLine", "borderBottom", "padding"] }] },
  { id: "U20", kind: "interaction", route: "/settings", find: `[...document.querySelectorAll("input")].find((e) => e.value === "Acme Inc.")`, request: "show a blue outline #2563eb when a field is focused",
    check: async (h) => { await h.go("/settings"); for (const f of [`[...document.querySelectorAll("input")].find((e) => e.value === "Acme Inc.")`, `document.querySelector("main select")`]) { await h.focus(f); const ok = await h.ev(`(() => { const s = cs(${f}); return (s.outlineStyle !== "none" && s.outlineColor === "rgb(37, 99, 235)") || s.borderColor === "rgb(37, 99, 235)" || s.boxShadow.includes("rgb(37, 99, 235)"); })()`); if (!ok) return false; } return true; },
    allow: [] },
  { id: "U21", kind: "interaction", route: "/dashboard", find: ROW("Docs Site"), request: "highlight table rows with #f5f5f4 when hovered",
    check: async (h) => { for (const [r, t] of [["/dashboard", "Docs Site"], ["/reports", "Billing summary"]]) { await h.go(r); await h.hover(ROW(t)); const ok = await h.ev(`[${ROW(t)}, ...${ROW(t)}.children].some((e) => cs(e).backgroundColor === "rgb(245, 245, 244)")`); if (!ok) return false; } return true; },
    allow: [] },
  { id: "U22", kind: "interaction", route: "/dashboard", find: T("h2", "Projects"), request: "add a small View all link on the right side of this heading",
    check: async (h) => { await h.go("/dashboard"); return h.ev(`(() => { const v = $$("#root a, #root button").find((e) => txt(e).startsWith("View all")); const p = $$("h2").find((e) => txt(e).startsWith("Projects")); if (!v || !p) return false; const a = v.getBoundingClientRect(), b = p.getBoundingClientRect(), main = document.querySelector("main").getBoundingClientRect(); const cy = (a.top + a.bottom) / 2; return cy > b.top - 12 && cy < b.bottom + 12 && a.left > main.left + 300; })()`); },
    allow: [{ r: "/dashboard", is: `el.tagName === "H2" && txt(el) === "Projects"`, props: ["margin", "display", "justifyContent", "alignItems", "flex", "minWidth"] }] },
  // bigger UI changes
  { id: "U23", kind: "bigger", route: "/dashboard", find: `document.querySelector("thead th")`, request: "let me sort the projects table by clicking the column headers",
    check: async (h) => { await h.go("/dashboard"); const col = `$$("tbody tr").map((e) => txt(e.firstElementChild))`; const start = await h.ev(`JSON.stringify(${col})`);
      if (start !== JSON.stringify(["Web App", "Design System", "Docs Site", "Marketing", "Mobile", "Internal Tools"])) return false;
      await h.click(`hit("th, th *", "Project")`); const once = JSON.parse(await h.ev(`JSON.stringify(${col})`)); const asc = ["Design System", "Docs Site", "Internal Tools", "Marketing", "Mobile", "Web App"];
      return JSON.stringify(once) === JSON.stringify(asc) || JSON.stringify(once) === JSON.stringify([...asc].reverse()); },
    allow: [{ is: `!!el.closest("table")`, props: ["*"] }] },
  { id: "U24", kind: "bigger", route: "/dashboard", find: T(".activity-card .label", "Last week"), request: "let me collapse and expand each activity card by clicking its title",
    check: async (h) => { await h.go("/dashboard"); const vis = (t) => `(() => { const c = $$(".activity-card").find((e) => e.textContent.includes(${JSON.stringify(t)})); return !!c && c.querySelector("ul")?.offsetParent != null && c.querySelector("ul").getBoundingClientRect().height > 0; })()`;
      if (!(await h.ev(vis("Composer run completed")))) return false; await h.click(`hit(".activity-card, .activity-card *", "Last week")`);
      if (await h.ev(vis("Composer run completed"))) return false; if (!(await h.ev(vis("Plan upgraded to Team")))) return false;
      await h.click(`hit(".activity-card, .activity-card *", "Last week")`); return h.ev(vis("Composer run completed")); },
    allow: [{ r: "/dashboard", is: `!!el.closest(".activity-card")`, props: ["*"] }] },
];
export const HELPERS = `window.$$ = (s) => [...document.querySelectorAll(s)]; window.txt = (e) => (e?.textContent ?? "").trim(); window.cs = (e) => getComputedStyle(e);
window.sameTop = ${sameTop.toString()};
window.dark = (e) => { const f = cs(e).filter.split("brightness(")[1]; return lum(cs(e).backgroundColor) * (f === undefined ? 1 : parseFloat(f)); };
window.hit = (sel, t) => { const c = $$(sel).filter((e) => txt(e).includes(t)); return c.find((e) => !c.some((d) => d !== e && e.contains(d))) ?? null; };
window.lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); if (m.length > 3 && m[3] === 0) return 1; return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };`;
