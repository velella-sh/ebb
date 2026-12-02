---
title: Canonical PURL migration
description: Planned Ebb rule identity upgrades and compatibility for existing lookups.
layout: doc
permalink: /migration-canonical-purls/
---

Ebb now accepts reviewed canonical PURLs alongside existing rule keys. The release introducing aliases keeps every stored PURL and rule ID. A later release may change the PURL field of the rules below no earlier than `0.2.4`, subject to the [API compatibility policy](https://velella.sh/ebb/api-stability/). Legacy PURLs will keep matching through aliases until at least `1.0`. The rule IDs themselves stay stable.

See the [identifier guide](https://velella.sh/ebb/identifiers/) and [published alias table](https://velella.sh/ebb/api/v1/aliases.json).

## Rules eligible for migration

### `pkg:generic/bun`

Canonical PURL `pkg:github/oven-sh/bun`.

- `deno.bun.runtime.eol-0.x`
- `deno.bun.runtime.eol-1.0`

### `pkg:generic/deno`

Canonical PURL `pkg:github/denoland/deno`.

- `deno.runtime.eol-0.x`
- `deno.runtime.eol-1.x`
- `deno.runtime.lts-2-1.end-of-support`
- `deno.runtime.lts-2-2.end-of-support`
- `deno.runtime.lts-2-5.end-of-support`
- `deno.runtime.lts-2-9.scheduled-end-of-support`

### `pkg:generic/elixir`

Canonical PURL `pkg:github/elixir-lang/elixir`.

- `elixir.runtime.eol-1.14`
- `elixir.runtime.eol-1.15`

### `pkg:generic/erlang`

Canonical PURL `pkg:github/erlang/otp`.

- `elixir.erlang.eol-25`
- `elixir.erlang.eol-26`

### `pkg:generic/kubernetes`

Canonical PURL `pkg:github/kubernetes/kubernetes`.

- `kubernetes.release.1.28-and-older`
- `kubernetes.release.end-of-life-1.29`
- `kubernetes.release.end-of-life-1.30`
- `kubernetes.release.end-of-life-1.31`
- `kubernetes.release.end-of-life-1.32`
- `kubernetes.release.end-of-life-1.33`
- `kubernetes.release.end-of-life-1.34`
- `kubernetes.release.end-of-life-1.35`
- `kubernetes.release.end-of-life-1.36`

### `pkg:generic/nodejs`

Canonical PURL `pkg:github/nodejs/node`.

- `nodejs.runtime.eol-18`
- `nodejs.runtime.eol-19`
- `nodejs.runtime.eol-20`
- `nodejs.runtime.eol-21`
- `nodejs.runtime.eol-22`
- `nodejs.runtime.eol-23`
- `nodejs.runtime.eol-24`
- `nodejs.runtime.eol-25`
- `nodejs.runtime.eol-26`
- `nodejs.runtime.eol-27`
- `nodejs.runtime.legacy`
- `nodejs.symbol.assert.calltracker`
- `nodejs.symbol.async-hooks.currentid`
- `nodejs.symbol.async-hooks.triggerid`
- `nodejs.symbol.buffer.constructor`
- `nodejs.symbol.child-process.customfds`
- `nodejs.symbol.crypto.certificate`
- `nodejs.symbol.crypto.createcipher`
- `nodejs.symbol.crypto.createcredentials`
- `nodejs.symbol.crypto.credentials`
- `nodejs.symbol.crypto.default-encoding`
- `nodejs.symbol.crypto.fips`
- `nodejs.symbol.crypto.hash`
- `nodejs.symbol.crypto.hmac`
- `nodejs.symbol.crypto.prng`
- `nodejs.symbol.crypto.rsa-pss-options`
- `nodejs.symbol.fs.access-constants`
- `nodejs.symbol.fs.exists`
- `nodejs.symbol.fs.lchmod`
- `nodejs.symbol.fs.rmdir-recursive`
- `nodejs.symbol.fs.stats`
- `nodejs.symbol.intl.v8breakiterator`
- `nodejs.symbol.module.createrequirefrompath`
- `nodejs.symbol.module.parent`
- `nodejs.symbol.module.register`
- `nodejs.symbol.net.setsimultaneousaccepts`
- `nodejs.symbol.os.getnetworkinterfaces`
- `nodejs.symbol.os.tmpdir`
- `nodejs.symbol.path.makelong`
- `nodejs.symbol.process.assert`
- `nodejs.symbol.process.binding`
- `nodejs.symbol.process.getactive`
- `nodejs.symbol.process.mainmodule`
- `nodejs.symbol.process.tickcallback`
- `nodejs.symbol.repl.builtinlibs`
- `nodejs.symbol.repl.builtinmodules`
- `nodejs.symbol.require.extensions`
- `nodejs.symbol.slowbuffer`
- `nodejs.symbol.timers.active`
- `nodejs.symbol.timers.enroll`
- `nodejs.symbol.timers.unenroll`
- `nodejs.symbol.timers.unrefactive`
- `nodejs.symbol.tls.convertnpnprotocols`
- `nodejs.symbol.tls.createsecurepair`
- `nodejs.symbol.tls.cryptostream`
- `nodejs.symbol.tls.parsecertstring`
- `nodejs.symbol.tls.securepair`
- `nodejs.symbol.url.parse`
- `nodejs.symbol.util.debug`
- `nodejs.symbol.util.error`
- `nodejs.symbol.util.extend`
- `nodejs.symbol.util.isarray`
- `nodejs.symbol.util.isboolean`
- `nodejs.symbol.util.isbuffer`
- `nodejs.symbol.util.isdate`
- `nodejs.symbol.util.iserror`
- `nodejs.symbol.util.isfunction`
- `nodejs.symbol.util.isnull`
- `nodejs.symbol.util.isnullorundefined`
- `nodejs.symbol.util.isnumber`
- `nodejs.symbol.util.isobject`
- `nodejs.symbol.util.isprimitive`
- `nodejs.symbol.util.isregexp`
- `nodejs.symbol.util.isstring`
- `nodejs.symbol.util.issymbol`
- `nodejs.symbol.util.isundefined`
- `nodejs.symbol.util.log`
- `nodejs.symbol.util.print`
- `nodejs.symbol.util.puts`
- `nodejs.symbol.util.tousvstring`
- `nodejs.symbol.util.types.isnativeerror`
- `nodejs.symbol.vm.runindebugcontext`
- `nodejs.symbol.vm.script.producecacheddata`

### `pkg:generic/powershell`

Canonical PURL `pkg:github/powershell/powershell`.

- `shell.powershell.end-of-life-6`
- `shell.powershell.end-of-life-7.0`
- `shell.powershell.end-of-life-7.1`
- `shell.powershell.end-of-life-7.2`
- `shell.powershell.end-of-life-7.3`
- `shell.powershell.end-of-life-7.4`
- `shell.powershell.end-of-life-7.5`

### `pkg:generic/ruby`

Canonical PURL `pkg:github/ruby/ruby`.

- `ruby.runtime.eol-1.9.3`
- `ruby.runtime.eol-2.0.0`
- `ruby.runtime.eol-2.1`
- `ruby.runtime.eol-2.2`
- `ruby.runtime.eol-2.3`
- `ruby.runtime.eol-2.4`
- `ruby.runtime.eol-2.5`
- `ruby.runtime.eol-2.6`
- `ruby.runtime.eol-2.7`
- `ruby.runtime.eol-3.0`
- `ruby.runtime.eol-3.1`
- `ruby.runtime.eol-3.2`
- `ruby.runtime.eol-3.3`

### `pkg:generic/rust`

Canonical PURL `pkg:github/rust-lang/rust`.

- `rust.toolchain.end-of-support-1.98-and-older`
- `rust.toolchain.end-of-support-1.99-and-older`

### `pkg:generic/sbt`

Canonical PURL `pkg:github/sbt/sbt`.

- `scala.sbt.eol-0.13`

### `pkg:generic/terraform`

Canonical PURL `pkg:github/hashicorp/terraform`.

- `terraform.cli.end-of-support-1.0`
- `terraform.cli.end-of-support-1.1`
- `terraform.cli.end-of-support-1.10`
- `terraform.cli.end-of-support-1.11`
- `terraform.cli.end-of-support-1.12`
- `terraform.cli.end-of-support-1.13`
- `terraform.cli.end-of-support-1.14`
- `terraform.cli.end-of-support-1.15`
- `terraform.cli.end-of-support-1.2`
- `terraform.cli.end-of-support-1.3`
- `terraform.cli.end-of-support-1.4`
- `terraform.cli.end-of-support-1.5`
- `terraform.cli.end-of-support-1.6`
- `terraform.cli.end-of-support-1.7`
- `terraform.cli.end-of-support-1.8`
- `terraform.cli.end-of-support-1.9`
- `terraform.function.list-map`
- `terraform.syntax.interpolation-only`
