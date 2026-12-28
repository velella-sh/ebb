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

## WordPress core (#3336)

[Supported Versions](https://wordpress.org/documentation/article/supported-versions/) says the only
officially supported version is the last major release, and that previous major releases "may or may
not get security updates". It gives no end date per line. 4.1–4.6 keeps its rule, which rests on a
dated security notice. Lines 4.7 and later, other than the current one, have no official end date.

## NixOS 22.05 and older (#3335)

The release announcements for 22.05, 21.11, 21.05, 20.09 and 20.03 state no support end day. Rules
start at 22.11.

## Magento Open Source 2.4 (#3337)

The [Adobe lifecycle policy](https://experienceleague.adobe.com/en/docs/commerce-operations/release/planning/lifecycle-policy)
dates Adobe Commerce lines only. The rules therefore use
`pkg:composer/magento/product-enterprise-edition` and are not applied to Magento Open Source.
