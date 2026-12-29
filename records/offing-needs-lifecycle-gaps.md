# Release lines without an authoritative end date

Checked on 2026-12-28 for the Offing needs epic (#3327). A line listed here has no rule because no
vendor source states that it ended. Absence from a download or support page is not treated as a claim.

## R (#3330)

[developer.r-project.org](https://developer.r-project.org/) describes the release cycle: an annual
x.y.0 release in spring, patch releases as needed, and a final patch of the previous series shortly
before the next x.y.0. It names no end of support or end of life day for any series. No R rules added.

## Zig (#3332)

The [Zig download page](https://ziglang.org/download/) lists releases and their dates. It publishes no
support policy and no end of support statement for any release. No Zig rules added.

## Julia (#3331)

[Supported Julia versions](https://julialang.org/downloads/support/) lists 1.13 as stable and 1.10 as
LTS. It does not say that other lines are unmaintained. The only explicit notice Ebb has is for 1.6,
which already has a rule. No further Julia rules added.

## WordPress core (#3336, #3436)

[Supported Versions](https://wordpress.org/documentation/article/supported-versions/) says the only
officially supported version is the last major release, and that previous major releases "may or may
not get security updates". It gives no end date per line. 4.1–4.6 keeps its rule, which rests on a
dated security notice. Read again on 2026-12-29: [decision 0015](decisions/0015-undated-release-lines.md)
makes 4.7–7.1 `unsupported` with no date. The [version check API](https://api.wordpress.org/core/version-check/1.7/)
offered 7.2 as the current release.

## NixOS 22.05 and older (#3335)

The release announcements for 22.05, 21.11, 21.05, 20.09 and 20.03 state no support end day. Rules
start at 22.11.

## Magento Open Source 2.4 (#3337, #3437)

The [Adobe lifecycle policy](https://experienceleague.adobe.com/en/docs/commerce-operations/release/planning/lifecycle-policy)
dates Adobe Commerce lines only. The rules therefore use
`pkg:composer/magento/product-enterprise-edition` and are not applied to Magento Open Source.

Checked on 2026-12-29, with no statement that an Open Source line is supported or ended:

- [Lifecycle policy PDF](https://www.adobe.com/content/dam/cc/en/legal/terms/enterprise/pdfs/Adobe-Commerce-Software-Lifecycle-Policy.pdf): "this Policy does not apply to Magento Open Source".
- [Release schedule](https://experienceleague.adobe.com/en/docs/commerce-operations/release/planning/schedule): extended support and isolated patches are for Adobe Commerce customers only.
- [Released versions](https://experienceleague.adobe.com/en/docs/commerce-operations/release/versions): dates Adobe Commerce lines only.
- [Magento Open Source release notes](https://experienceleague.adobe.com/en/docs/commerce-operations/release/notes/magento-open-source/overview): no support end.
- [magento2 SECURITY.md](https://github.com/magento/magento2/blob/2.4-develop/SECURITY.md) and [README](https://github.com/magento/magento2/blob/2.4-develop/README.md): no supported versions.

Lines without a rule answer `no-data` with `support-not-stated`.

## GHC (#3329)

[GHC versions](https://gitlab.haskell.org/ghc/ghc/-/wikis/GHC-Status) marks 9.4 and 9.2 "Not recommended for
use" with no further release planned. It states no end of support or end of life for any series, and no
day. The same page guarantees LTS releases a support window of at least two years, which is a minimum and
not an end date. No GHC rules added.

## Unreal Engine (#3333)

Epic's [release documentation](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-releases)
publishes no support policy and no end of support statement for any engine version. No Unreal rules added.

## Unity (#3334)

[Unity 6 release support](https://unity.com/releases/unity-6/support) dates only 6.0 and 6.3 LTS, which
have rules, as does 2021.3. The [2022 LTS page](https://unity.com/releases/2022-lts) says monthly updates
ran "until mid-2024", which names no month and no end of support. No end statement was found for 2020.3 and
older. Update releases (6.1, 6.2 and so on) are not LTS lines. No further Unity rules added.

## Unity and Unreal Engine, second search (#3433, #3434)

Checked on 2026-12-29.

- [2020.3.47f1 release notes](https://unity.com/releases/editor/whats-new/2020.3.47f1): "2020.3 will reach the end of
  support in May 2023".
- [2020.3.48f1 release notes](https://unity.com/releases/editor/whats-new/2020.3.48f1): "the 2020.3 LTS stream has
  reached End-of-Support and 2020.3.48 is the final patch version". 2020.3 now has a rule.
- Release notes of 2017.4.40f1, 2018.4.36f1, 2019.4.40f1, 2019.4.41f1, 2020.1.17f1, 2020.2.7f1, 2021.2.19f1,
  2021.3.45f1, 2022.2.21f1, 2022.3.62f1, 2022.3.62f3, 2023.2.20f1, 6000.1.17f1 and 6000.2.15f1 (same URL pattern):
  no end of support notice.
- [2019 LTS page](https://unity.com/releases/2019-lts): monthly updates "until mid-2022", which names no day.
- [2022 LTS page](https://unity.com/releases/2022-lts): "until mid-2024". A forum reply that no further public
  2022.3 releases are planned is not a source.
- [Unreal Engine releases](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-releases) and the
  [5.0 release thread](https://forums.unrealengine.com/t/unreal-engine-5-0-released/512996): no support policy and no
  end of support statement.

Lines without a rule answer `no-data` with `reason: "support-not-stated"`.

## Browser extension manifest keys and permissions (#3338)

Rules cover `browser_action` (Chrome, Firefox), `page_action` (Chrome), `browser_style` (Firefox) and
Chrome `background.scripts`, `background.page` and `background.persistent` (#3464). developer.chrome.com
refused automated reads of the service worker migration page (HTTP 403), so the background rules cite
[its source in Google's repository](https://github.com/GoogleChrome/developer.chrome.com/blob/c3430fa52f4a9140873be6313e06ae27786059fd/site/en/docs/extensions/migrating/to-service-workers/index.md).
Left out:

- Edge: its [Manifest V3 timeline](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/manifest-v3)
  and API table name no manifest key or permission. Manifest V2 itself already has a rule.
- Chrome `webRequestBlocking`: [still available](https://developer.chrome.com/docs/extensions/develop/migrate/blocking-web-requests)
  to policy-installed Manifest V3 extensions, so no version range describes its removal.
- `content_security_policy`, `web_accessible_resources` and host patterns in `permissions`: the keys remain
  in Manifest V3; only the value format changes.
- Firefox host patterns in `optional_permissions`: a value format, not a key or permission.
- Firefox `page_action.pinned`: an ignored property since Firefox 89, unrelated to the manifest version that
  these ranges describe.
- Permission names, checked again on 2026-12-29: no page read documents one as deprecated or removed for a
  manifest version. Sources: Chrome's [declare permissions](https://github.com/GoogleChrome/developer.chrome.com/blob/main/site/en/docs/extensions/mv3/declare_permissions/index.md),
  [permission warnings](https://github.com/GoogleChrome/developer.chrome.com/blob/main/site/en/docs/extensions/mv3/permission_warnings/index.md)
  and [manifest migration](https://github.com/GoogleChrome/developer.chrome.com/blob/main/site/en/docs/extensions/migrating/manifest/index.md)
  sources (archived in 2024; developer.chrome.com's permission list refused automated reads), Edge's
  [declare permissions](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/declare-permissions)
  and MDN's [permissions](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/permissions).
  MDN's [compatibility data](https://github.com/mdn/browser-compat-data/blob/main/webextensions/manifest/permissions.json)
  records `browsingData` and `topSites` as removed from Firefox for Android in version 79. That is a platform
  gap with no date or manifest version, and Ebb has no Firefox for Android extension identity. No rules added.
