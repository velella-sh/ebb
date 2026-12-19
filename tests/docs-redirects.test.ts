import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { parse as parseYaml } from "yaml";
import { inventoryDocs, readDocsNavigation } from "../tools/docs/docs-inventory.js";

const fixture = JSON.parse(readFileSync("tests/fixtures/docs-permalinks-2156bf4.json", "utf8")) as {
  commit: string;
  addresses: Record<string, string>;
};
const redirects = (parseYaml(readFileSync("docs/mizzen.yml", "utf8")) as { redirects: Record<string, string> })
  .redirects;
const current = new Set(inventoryDocs(process.cwd()).pages.flatMap(({ permalink }) => permalink ?? []));

function missingAddresses(original: string[], routes: ReadonlySet<string>, targets: Record<string, string>): string[] {
  return original.filter((route) => !routes.has(route) && !routes.has(targets[route]?.split("#")[0] ?? ""));
}

test("all baseline documentation routes remain available through a current page or a single redirect", () => {
  const original = Object.values(fixture.addresses);
  assert.equal(fixture.commit, "2156bf4");
  assert.equal(original.length, 129);
  assert.equal(new Set(original).size, original.length);
  assert.deepEqual(missingAddresses(original, current, redirects), []);
  for (const [source, target] of Object.entries(redirects)) {
    assert.ok(!current.has(source), "redirect overlaps current page " + source);
    assert.ok(current.has(target.split("#")[0]!), "redirect target is not a current page " + target);
  }
  assert.deepEqual(missingAddresses(["/old/"], new Set(["/new/"]), {}), ["/old/"]);
});

test("navigation targets current pages and stays within the navigation limits", () => {
  const groups = readDocsNavigation("docs");
  const items = groups.flatMap(({ children }) => children);
  assert.ok(items.length <= 40);
  assert.ok(groups.every(({ children }) => children.length <= 10));
  for (const { url } of items) {
    assert.ok(current.has(url.split("#")[0]!), "navigation points outside the current docs " + url);
  }
});

const htmlDir = process.env.EBB_SITE_BUILT_HTML;
test("the built site serves every old address and every redirect fragment", { skip: !htmlDir }, () => {
  const site = "https://velella.sh/ebb";
  const getHtml = (route: string) => {
    const file = basename(route).includes(".") && !route.endsWith("/") ? route : join(route, "index.html");
    return readFileSync(join(htmlDir!, file), "utf8");
  };
  for (const route of Object.values(fixture.addresses)) {
    const html = getHtml(route);
    const target = redirects[route];
    if (!target) {
      assert.ok(html.includes('rel="canonical"'), "page lacks a canonical URL " + route);
      continue;
    }
    assert.ok(html.includes('content="0; url=' + site + target + '"'), "wrong built redirect " + route);
    const [page, fragment] = target.split("#") as [string, string | undefined];
    const destination = getHtml(page);
    if (fragment) assert.ok(destination.includes('id="' + fragment + '"'), "missing redirect anchor " + target);
  }
});
