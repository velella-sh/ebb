import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import { verifyFramework } from "../../tools/precision/verify-frameworks.js";
import { verifyLines } from "../../tools/precision/verify-lines.js";

const table = (...rows: string[][]) =>
  "<table>" + rows.map((r) => "<tr>" + r.map((c) => `<td>${c}</td>`).join("") + "</tr>").join("") + "</table>";
const rule = (url: string, purl: string, vers: string, event: string, deadline?: string, replacement?: string) =>
  ({
    purl,
    vers: "vers:" + vers,
    event,
    deadline,
    replacement,
    sources: [{ url }],
    provenance: { reviewedAt: "2026-12-28" },
  }) as unknown as RegistryV2Rule;

const electron = "https://releases.electronjs.org/schedule";
const wagtail = "https://github.com/wagtail/wagtail/wiki/Release-schedule";
const ansible = "https://docs.ansible.com/projects/ansible/latest/reference_appendices/release_and_maintenance.html";
const perl = "https://raw.githubusercontent.com/Perl/perl5/v5.44.0/pod/perlpolicy.pod";
const kubernetes = "https://kubernetes.io/releases/";

const pages: Record<string, string> = {
  [electron]: table(["Release", "End of Life"], ["42.0.0", "Oct 20, 2026"], ["43.0.0", "Jan 5, 2027†"]),
  [wagtail]: table(
    ["Version", "Release date", "Active support", "Security support"],
    ["7.4 LTS", "4 May 2026", "2 November 2027", "2 November 2027"],
    ["7.3", "2 February 2026", "4 May 2026", "25 August 2026"],
  ),
  [ansible]:
    table(["Version", "Support", "End Of Life"], ["2.21", "GA", "Nov 2027"], ["2.17", "GA", "EOL Nov 2025"]) +
    table(
      ["Ansible Community Package Release", "Status"],
      ["15.x Changelogs", "Current- Latest"],
      ["13.x Changelogs", "Unmaintained (end of life)"],
    ),
  [perl]: "    5.42.x   2025-Jul-03   Full support\n    [ Any older stable release ]   End of life\n",
  [kubernetes]:
    " 1.37 Latest Release: 1.37.4 (released: 2026-12-08 ) End of Life: 2027-10-28 " +
    table(["Minor Version", "Final Patch Release", "End Of Life Date"], ["1.34", "1.34.13", "2026-10-27"]),
};
const read = async (url: string) => pages[url]!;

test("release line readers confirm the stated claim and contradict a wrong one", async () => {
  const cases: [RegistryV2Rule, string | undefined][] = [
    [rule(electron, "pkg:npm/electron", "npm/>=42.0.0|<43.0.0-0", "end-of-life", "2026-10-20"), "agree"],
    [rule(electron, "pkg:npm/electron", "npm/>=42.0.0|<43.0.0-0", "end-of-life", "2026-10-21"), "disagree"],
    // An estimated date confirms nothing.
    [rule(electron, "pkg:npm/electron", "npm/>=43.0.0|<44.0.0-0", "end-of-life", "2026-10-20"), undefined],
    [
      rule(
        wagtail,
        "pkg:pypi/wagtail",
        "pypi/>=7.3|<7.4",
        "end-of-support",
        "2026-08-25",
        "Wagtail 7.4 LTS or a newer supported release",
      ),
      "agree",
    ],
    [rule(wagtail, "pkg:pypi/wagtail", "pypi/>=7.3|<7.4", "end-of-support", "2026-05-04"), "disagree"],
    [rule(ansible, "pkg:pypi/ansible-core", "pypi/>=2.17|<2.18", "end-of-life", "2025-11-30"), "agree"],
    [rule(ansible, "pkg:pypi/ansible-core", "pypi/>=2.17|<2.18", "end-of-life", "2025-05-31"), "disagree"],
    [rule(ansible, "pkg:pypi/ansible", "pypi/>=13|<14", "end-of-life"), "agree"],
    [rule(ansible, "pkg:pypi/ansible", "pypi/>=15|<16", "end-of-life"), "disagree"],
    [rule(perl, "pkg:generic/perl", "semver/>=5.40.0|<5.41.0-0", "end-of-life"), "agree"],
    [rule(perl, "pkg:generic/perl", "semver/>=5.42.0|<5.43.0-0", "end-of-life"), "disagree"],
    [
      rule(kubernetes, "pkg:github/kubernetes/kubernetes", "semver/>=1.34.0|<1.35.0", "end-of-life", "2026-10-27"),
      "agree",
    ],
    [
      rule(kubernetes, "pkg:github/kubernetes/kubernetes", "semver/>=1.37.0|<1.38.0", "end-of-life", "2027-10-28"),
      "disagree",
    ],
  ];
  for (const [subject, expected] of cases)
    assert.equal(await verifyLines(subject, read), expected, `${subject.purl} ${subject.vers} ${subject.deadline}`);
});

test("Laravel 5 releases are read one minor line at a time", async () => {
  const notes = "| Version | Security Fixes Until |\n| --- | --- |\n| 5.5 (LTS) | August 30th, 2020 |";
  const subject = (deadline: string) =>
    ({
      ...rule(
        "https://example.org",
        "pkg:composer/laravel/framework",
        "composer/>=5.5.0|<5.6.0-0",
        "end-of-support",
        deadline,
      ),
      provenance: { importer: "framework-laravel" },
    }) as RegistryV2Rule;
  const vendor = async (url: string) => (url.endsWith(".md") ? notes : '{"name":"laravel/framework"}');
  assert.equal(await verifyFramework(subject("2020-08-30"), vendor), "agree");
  assert.equal(await verifyFramework(subject("2020-02-29"), vendor), "disagree");
});

test("Ubuntu, RabbitMQ, AWS Java and Node 20 readers confirm and contradict claims", async () => {
  const ubuntu = "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv";
  const rabbitmq = "https://www.rabbitmq.com/release-information";
  const aws = "https://raw.githubusercontent.com/aws/aws-sdk-java/master/README.md";
  const blog = "https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/";
  const action = (tag: string) => `https://raw.githubusercontent.com/o/a/${tag}/action.yml`;
  const sources: Record<string, string> = {
    [ubuntu]: "version,codename,series,created,release,eol\n25.04,Plucky,plucky,2024-10-31,2025-04-17,2026-01-15",
    [rabbitmq]: "<p> 4.3.0 </p><p>Release Notes</p> <b>23 Apr 2026</b> <b>31 Jan 2027</b> <b>30 Apr 2028</b>",
    [aws]: "[The AWS SDK for Java 1.x reached end-of-support on December 31, 2025][post]",
    "https://repo1.maven.org/maven2/com/amazonaws/aws-java-sdk-ec2/maven-metadata.xml":
      "<artifactId>aws-java-sdk-ec2</artifactId>",
    [blog]: "<h1>Node 20 is no longer available in GitHub Actions</h1>",
    [action("v1.0.0")]: 'runs:\n  using: "node20"\n',
    [action("v2.0.0")]: 'runs:\n  using: "node24"\n',
  };
  const vendor = async (url: string) => sources[url]!;
  const runtime = (vers: string) => ({
    ...rule(blog, "pkg:github/o/a", vers, "end-of-support", "2026-09-23", "o/a@v2.0.0 or later"),
    sources: [blog, action("v1.0.0"), action("v2.0.0")].map((url) => ({ url })),
  });
  const cases: [RegistryV2Rule, string | undefined][] = [
    [rule(ubuntu, "pkg:generic/ubuntu", "semver/>=25.4.0|<25.5.0", "end-of-life", "2026-01-15"), "agree"],
    [rule(ubuntu, "pkg:generic/ubuntu", "semver/>=25.4.0|<25.5.0", "end-of-life", "2026-01-16"), "disagree"],
    [rule(rabbitmq, "pkg:generic/rabbitmq", "semver/>=4.3.0|<4.4.0", "scheduled-end-of-life", "2027-01-31"), "agree"],
    [rule(rabbitmq, "pkg:generic/rabbitmq", "semver/>=4.3.0|<4.4.0", "end-of-life", "2027-01-31"), "disagree"],
    [
      rule(aws, "pkg:maven/com.amazonaws/aws-java-sdk-ec2", "maven/>=1.0.0|<2.0.0", "end-of-support", "2025-12-31"),
      "agree",
    ],
    [
      rule(aws, "pkg:maven/com.amazonaws/aws-java-sdk-ec2", "maven/>=1.0.0|<2.0.0", "end-of-support", "2026-01-01"),
      "disagree",
    ],
    [runtime("semver/<2.0.0") as RegistryV2Rule, "agree"],
    // A range that reaches the successor is not the claim the manifests support.
    [runtime("semver/<=2.0.0") as RegistryV2Rule, undefined],
  ];
  for (const [subject, expected] of cases)
    assert.equal(await verifyLines(subject, vendor), expected, `${subject.purl} ${subject.vers} ${subject.deadline}`);
});
