---
title: Canonical PURL migration
description: Ebb rule identity upgrades in 0.2.5 and compatibility for existing lookups.
layout: doc
permalink: /migration-canonical-purls/
---

Ebb accepts reviewed canonical PURLs alongside the earlier rule keys. In `0.2.5` the stored PURL field of the rules below changed from the generic key to the canonical repository PURL, as the [API compatibility policy](https://velella.sh/ebb/api-stability/) allows. Legacy PURLs keep matching through aliases until at least `1.0`; results for a legacy query differ from the canonical query only in `matchedVia: "alias"`. The rule IDs themselves did not change.

Counts before and after the switch are in `metrics/purl/before-0.2.5.json` and `metrics/purl/after-0.2.5.json`. The static API keeps a per-PURL document under each legacy path with a `canonical` pointer to the canonical path.

See the [identifier guide](https://velella.sh/ebb/identifiers/) and [published alias table](https://velella.sh/ebb/api/v1/aliases.json).

## Rules migrated in 0.2.5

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

- `elixir.erlang.eol-23`
- `elixir.erlang.eol-24`
- `elixir.erlang.eol-25`
- `elixir.erlang.eol-26`

### `pkg:generic/helm`

Canonical PURL `pkg:github/helm/helm`.

- `infrastructure.helm.end-of-active-support-2`
- `infrastructure.helm.end-of-active-support-3`
- `infrastructure.helm.eol-2`
- `infrastructure.helm.eol-3`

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

- `nodejs.module.linklist.removed`
- `nodejs.module.stream-internals.removed`
- `nodejs.module.stream-wrap.removed`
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
- `nodejs.symbol.async-hooks.runinasyncidscope.removed`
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
- `nodejs.symbol.crypto.tobuf.removed`
- `nodejs.symbol.fs.access-constants`
- `nodejs.symbol.fs.exists`
- `nodejs.symbol.fs.lchmod`
- `nodejs.symbol.fs.rmdir-recursive`
- `nodejs.symbol.fs.stats`
- `nodejs.symbol.fs.syncwritestream.removed`
- `nodejs.symbol.global-alias.removed`
- `nodejs.symbol.intl.v8breakiterator`
- `nodejs.symbol.module.createrequirefrompath`
- `nodejs.symbol.module.debug.removed`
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
- `nodejs.symbol.util.types.iswebassemblycompiledmodule.removed`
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
- `shell.powershell.scheduled-eol-7.6`

### `pkg:generic/python`

Canonical PURL `pkg:github/python/cpython`.

- `python.module.aifc.removed`
- `python.module.asynchat.removed`
- `python.module.asyncore.removed`
- `python.module.audioop.removed`
- `python.module.binhex.removed`
- `python.module.cgi.removed`
- `python.module.cgitb.removed`
- `python.module.chunk.removed`
- `python.module.crypt.removed`
- `python.module.distutils.removed`
- `python.module.imghdr.removed`
- `python.module.imp.removed`
- `python.module.lib2to3.removed`
- `python.module.mailcap.removed`
- `python.module.msilib.removed`
- `python.module.nis.removed`
- `python.module.nntplib.removed`
- `python.module.ossaudiodev.removed`
- `python.module.pipes.removed`
- `python.module.smtpd.removed`
- `python.module.sndhdr.removed`
- `python.module.spwd.removed`
- `python.module.sre.removed`
- `python.module.sunau.removed`
- `python.module.telnetlib.removed`
- `python.module.tkinter.tix.removed`
- `python.module.typing.io-re.removed`
- `python.module.uu.removed`
- `python.module.xdrlib.removed`
- `python.runtime.eol-3.10-and-older`
- `python.runtime.eol-3.11`
- `python.runtime.eol-3.12`
- `python.runtime.eol-3.13`
- `python.runtime.eol-3.14`
- `python.runtime.eol-3.15`
- `python.runtime.eol-3.16`
- `python.runtime.eol-3.9-and-older`
- `python.symbol.argparse.booleanoptionalaction-params.removed`
- `python.symbol.ast.constant-aliases.removed`
- `python.symbol.ast.constant-nodes`
- `python.symbol.asyncio.child-watcher`
- `python.symbol.asyncio.child-watchers.removed`
- `python.symbol.asyncio.coroutine.removed`
- `python.symbol.asyncio.get-event-loop`
- `python.symbol.binascii.hqx.removed`
- `python.symbol.configparser.legacyinterpolation.removed`
- `python.symbol.configparser.safeconfigparser`
- `python.symbol.ctypes.setpointertype`
- `python.symbol.ctypes.setpointertype.removed`
- `python.symbol.datetime.utcfromtimestamp`
- `python.symbol.datetime.utcnow`
- `python.symbol.email.utils.localtime-isdst.removed`
- `python.symbol.ftplib.ssl-version.removed`
- `python.symbol.gettext.codeset.removed`
- `python.symbol.glob.glob0`
- `python.symbol.glob.glob0.removed`
- `python.symbol.http.server.cgihttprequesthandler`
- `python.symbol.http.server.cgihttprequesthandler.removed`
- `python.symbol.imp.cache-from-source`
- `python.symbol.imp.find-module`
- `python.symbol.imp.get-magic`
- `python.symbol.imp.get-suffixes`
- `python.symbol.imp.get-tag`
- `python.symbol.imp.load-module`
- `python.symbol.imp.load-source`
- `python.symbol.imp.new-module`
- `python.symbol.imp.reload`
- `python.symbol.imp.source-from-cache`
- `python.symbol.importlib.abc.finder.removed`
- `python.symbol.importlib.abc.resources.removed`
- `python.symbol.importlib.resources.files-package.removed`
- `python.symbol.importlib.util.module-for-loader`
- `python.symbol.importlib.util.set-loader`
- `python.symbol.importlib.util.set-package`
- `python.symbol.inspect.getargspec.removed`
- `python.symbol.io.openwrapper`
- `python.symbol.locale.format`
- `python.symbol.locale.getdefaultlocale`
- `python.symbol.locale.resetlocale`
- `python.symbol.opcode.pseudo.removed`
- `python.symbol.pkgutil.find-loader`
- `python.symbol.pkgutil.get-loader.removed`
- `python.symbol.pkgutil.impimporter.removed`
- `python.symbol.platform.java-ver`
- `python.symbol.platform.java-ver.removed`
- `python.symbol.pty.master-open`
- `python.symbol.pty.master-open.removed`
- `python.symbol.re.template.removed`
- `python.symbol.shutil.rmtree-onerror`
- `python.symbol.smtpd.mailmanproxy.removed`
- `python.symbol.sqlite3.enable-shared-cache`
- `python.symbol.sqlite3.optimizedunicode`
- `python.symbol.sqlite3.version.removed`
- `python.symbol.ssl.match-hostname`
- `python.symbol.ssl.rand-pseudo-bytes`
- `python.symbol.ssl.wrap-socket`
- `python.symbol.stdlib.keyfile-certfile.removed`
- `python.symbol.sys.enablelegacywindowsfsencoding`
- `python.symbol.sysconfig.expand-makefile-vars`
- `python.symbol.sysconfig.is-python-build-check-home.removed`
- `python.symbol.typing.bytestring`
- `python.symbol.typing.no-type-check-decorator`
- `python.symbol.typing.no-type-check-decorator.removed`
- `python.symbol.unittest.make-suite`
- `python.symbol.unittest.removed-aliases`
- `python.symbol.unittest.texttestresult-alias.removed`
- `python.symbol.urllib.parse.quoter.removed`
- `python.symbol.urllib.request.urlopen-cafile`
- `python.symbol.urllib.request.urlopener.removed`
- `python.symbol.webbrowser.macosx`

### `pkg:generic/redis`

Canonical PURL `pkg:github/redis/redis`.

- `database.redis.end-of-life-5.0`
- `database.redis.end-of-life-6.0`
- `database.redis.end-of-life-6.2`
- `database.redis.end-of-life-7.0`
- `database.redis.end-of-life-7.2`
- `database.redis.end-of-life-7.4`
- `database.redis.end-of-life-8.0`
- `database.redis.end-of-life-8.2`
- `database.redis.end-of-life-8.4`
- `database.redis.end-of-life-8.6`
- `database.redis.end-of-life-8.8`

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

- `rust.toolchain.end-of-support-1.100.0`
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
