import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CopiesTag } from "../packages/extension/src/ui/CopiesTag.tsx";

const render = (count: number | undefined) => renderToStaticMarkup(<CopiesTag count={count} />);

test("the plate says how many copies a shared component has on the page", () => {
  assert.match(render(3), /3 on this page/);
});

test("one copy, or a pin from before the count, says nothing", () => {
  assert.equal(render(1), "");
  assert.equal(render(undefined), "");
});
