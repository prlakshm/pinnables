import { test } from "@playwright/test";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { TEST_MANIFEST } from "./test-cases";
import { NEEDS_INTERACTION } from "./interactions";
import { hashTestId } from "../lib/hash-test-id";
import { isCorrectFile } from "./utils/is-correct-file";

const OUTF = process.env.PIN_OUT!;
const CAPTURE = readFileSync(join(__dirname, process.env.PIN_CAPTURE ?? "pin-capture.js"), "utf8");

test.use({ channel: "chrome" });
test("capture from an isolated world, the way the extension's content script does", async ({ page }) => {
  test.setTimeout(1_800_000);
  await page.goto("/", { waitUntil: "load", timeout: 120_000 });
  await page.waitForFunction(() => (window as any).__BENCH__?.list?.().length >= 2, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const client = await page.context().newCDPSession(page);
  let contextId = 0;
  const setUp = async () => {
    await page.addScriptTag({ path: join(__dirname, process.env.PIN_HELPER ?? "page-helper-filled.js") });
    await page.evaluate(() => (window as any).PinHelper.installPageHelper());
    const { frameTree } = await client.send("Page.getFrameTree");
    ({ executionContextId: contextId } = await client.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "pinnables-content-script" }));
    const loaded = await client.send("Runtime.evaluate", { expression: `${CAPTURE}\n;typeof PinCapture`, contextId, returnByValue: true });
    if (loaded.result.value !== "object") throw new Error("capture did not load in the isolated world");
  };
  const stillThere = async () => {
    try {
      const r = await client.send("Runtime.evaluate", { expression: "typeof PinCapture", contextId, returnByValue: true });
      return r.result.value === "object" && (await page.evaluate(() => Boolean((window as any).__pinnablesPageHelper)));
    } catch { return false; }
  };
  await setUp();
  const rows: any[] = [];
  for (const entry of TEST_MANIFEST) {
    const id = hashTestId(entry.testId);
    const row: any = { id: entry.id, testId: entry.testId, description: entry.description, expected: entry.filePath, componentName: entry.componentName };
    try {
      if (NEEDS_INTERACTION[entry.testId]) await NEEDS_INTERACTION[entry.testId](page);
      if (!(await stillThere())) await setUp();
      const r = await client.send("Runtime.evaluate", {
        contextId, returnByValue: true,
        expression: `(() => { const el = document.querySelector('[data-testid="${id}"]'); if (!el) return null; return { pin: PinCapture.measureElement(el) }; })()`,
      });
      if (r.exceptionDetails) row.error = String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 200);
      else if (!r.result.value) row.error = "not on page";
      else {
        row.pin = r.result.value.pin;
        row.ok = isCorrectFile(row.pin.sourceFile, entry.filePath);
        row.okUsed = row.ok || (row.pin.usedIn ?? []).some((f: string) => isCorrectFile(f, entry.filePath));
      }
    } catch (error) { row.error = String(error).slice(0, 200); }
    rows.push(row);
  }
  writeFileSync(OUTF, JSON.stringify(rows, null, 1));
});
