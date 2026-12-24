import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { parse as parseYaml } from "yaml";
import { inventoryDocs, readDocsNavigation } from "../tools/docs/docs-inventory.js";

const fixture = JSON.parse(readFileSync("tests/fixtures/docs-permalinks-2156bf4.json", "utf8")) as {
  commit: string;
  addresses: Record<string, string>;
};
const { additions } = JSON.parse(readFileSync("tests/fixtures/docs-permalinks-faaf1434.json", "utf8")) as {
  additions: Record<string, string>;
};
const history = [...Object.values(fixture.addresses), ...Object.values(additions)];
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
  assert.equal(new Set(history).size, 152);
  assert.deepEqual(missingAddresses(history, current, redirects), []);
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

// Mizzen runs only after merge, so catch a layout the Lateen theme lacks here.
test("every page names a layout the site theme has", () => {
  const known = new Set(["doc", "home", "list", "not-found", "record"]);
  const unknown = readdirSync("docs", { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".md"))
    .filter((file) => {
      const layout = /^---\n(?:(?!---\n).*\n)*?layout: *(.*)\n/.exec(readFileSync(join("docs", file), "utf8"))?.[1];
      return layout !== undefined && !known.has(layout);
    });
  assert.deepEqual(unknown, []);
});

test("the maintenance map includes every published route and redirect destination", () => {
  const map = readFileSync("records/decisions/0012-docs-structure.md", "utf8").split("## Documentation inventory")[1]!;
  for (const route of [...current, ...Object.values(redirects)]) {
    assert.ok(map.includes("](" + route + ")"), "missing inventory link " + route);
  }
});

const htmlDir = process.env.EBB_SITE_BUILT_HTML;
const live = process.env.EBB_DOCS_LIVE === "1";
test("all published pages, navigation and redirect anchors resolve", { skip: !htmlDir && !live }, async () => {
  const site = "https://velella.sh/ebb";
  const anchors = [
    ...Object.values(redirects),
    ...readDocsNavigation("docs").flatMap((group) => group.children.map((item) => item.url)),
  ];
  const routes = [...current, ...Object.keys(redirects)];
  async function checkRoute(route: string) {
    let html: string;
    if (live) {
      const response = await fetch(site + route, { signal: AbortSignal.timeout(30000), redirect: "error" });
      assert.ok(response.ok, route + " returned " + response.status);
      html = await response.text();
    } else {
      const file = basename(route).includes(".") && !route.endsWith("/") ? route : join(route, "index.html");
      html = readFileSync(join(htmlDir!, file), "utf8");
    }
    const target = redirects[route];
    if (target) {
      assert.ok(html.includes('content="0; url=' + site + target + '"'), "wrong redirect " + route);
      return;
    }
    assert.ok(html.includes('rel="canonical"'), "page lacks a canonical URL " + route);
    for (const link of anchors) {
      const [page, fragment] = link.split("#");
      if (page === route && fragment) assert.ok(html.includes('id="' + fragment + '"'), "missing anchor " + link);
    }
  }
  for (let i = 0; i < routes.length; i += 5) await Promise.all(routes.slice(i, i + 5).map(checkRoute));
});
