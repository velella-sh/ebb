import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { osReleaseDrafts, osReleaseSources, osReleaseUrl } from "../../tools/importers/os-releases.js";

const today = "2026-12-20";
const lifecycle = "https://learn.microsoft.com/en-us/lifecycle/products/";
const table = (headers: string[], ...rows: string[][]) =>
  `<table><tr>${headers.map((cell) => `<th>${cell}</th>`).join("")}</tr>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
    .join("")}</table>`;
const draft = (url: string, body: string, read: (url: string) => string | undefined = () => undefined) =>
  osReleaseDrafts(url, body, today, read).map(({ purl, event, deadline, vers }) => [purl, event, deadline, vers]);

describe("operating system release drafts", () => {
  it("accepts only the publisher pages it can read", () => {
    assert.ok(osReleaseUrl(osReleaseSources.rocky));
    assert.ok(osReleaseUrl(`${lifecycle}windows-server-2022`));
    assert.ok(osReleaseUrl("https://bodhi.fedoraproject.org/releases/F42"));
    assert.ok(!osReleaseUrl("https://example.test/"));
  });

  it("drafts Fedora only from a matching, published release record", () => {
    const url = "https://bodhi.fedoraproject.org/releases/F42";
    const record = { name: "F42", version: "42", state: "current", eol: "2027-05-01" };
    assert.deepEqual(draft(url, JSON.stringify(record)), [
      ["pkg:generic/fedora", "scheduled-end-of-life", "2027-05-01", "vers:semver/>=42.0.0|<43.0.0"],
    ]);
    assert.deepEqual(draft(url, JSON.stringify({ ...record, state: "pending" })), []);
  });

  it("reads Rocky, AlmaLinux, Oracle, openSUSE and FreeBSD schedules", () => {
    const rocky = table(
      ["Release", "Active Support Ends", "End of Life"],
      ["Rocky Linux 9", "2027-05-31", "2032-05-31"],
    );
    assert.equal(draft(osReleaseSources.rocky, rocky).length, 2);
    const alma =
      "<p>AlmaLinux OS 9 Version 9 will have active support until May 31, 2027, and security support until May 31, 2032.</p>";
    assert.equal(draft(osReleaseSources.alma, alma).length, 2);
    const oracle = "Oracle Linux 9 July 2022 June 2032 June 2034 Indefinite";
    assert.equal(draft(osReleaseSources.oracle, oracle)[0]![1], "end-of-active-support");
    const leap = "<p>Leap 15.6: End of Life Run by the Product Schedule April 30, 2026</p>";
    assert.deepEqual(draft(osReleaseSources.leap, leap)[0]!.slice(0, 3), [
      "pkg:generic/opensuse-leap",
      "end-of-life",
      "2026-04-30",
    ]);
    const freebsd = table(["Branch", "Expected EoL"], ["releng/14.3", "2027-06-30"], ["releng/12.4", "2023-12-31"]);
    assert.deepEqual(draft(osReleaseSources.freebsd, freebsd), [
      ["pkg:generic/freebsd", "scheduled-end-of-life", "2027-06-30", "vers:semver/14.3.0-RELEASE|14.3.0"],
    ]);
  });

  it("converts Microsoft's UTC timestamps to the Pacific day it shows", () => {
    const server = table(
      ["Listing", "Mainstream End Date", "Extended End Date"],
      ["Windows Server 2022", "Mainstream: 10/14/2027 6:00:00 AM", "Extended: 10/15/2031 6:00:00 AM"],
    );
    assert.deepEqual(
      draft(`${lifecycle}windows-server-2022`, server).map((row) => row[1]),
      ["end-of-active-support", "end-of-extended-support"],
    );
  });

  it("drafts Windows editions only when the release page identifies the build", () => {
    const url = `${lifecycle}windows-11-home-and-pro`;
    const page = table(["Version", "End Date"], ["Version 25H2", "End: 10/12/2027 6:00:00 AM"]);
    const inventory = table(["Version", "Latest build"], ["25H2", "26200.1000"]);
    assert.equal(draft(url, page).length, 0);
    assert.deepEqual(
      draft(url, page, () => inventory).map((row) => row[0]),
      ["pkg:generic/windows-11-home-pro"],
    );
    assert.deepEqual(draft(`${lifecycle}windows-12`, page), []);
  });
});
