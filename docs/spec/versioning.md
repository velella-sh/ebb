---
title: Compatibility and extensions
description: Lifecycle Format compatibility and extension policy.
layout: doc
permalink: /spec/versioning/
---

The Lifecycle Format is a single living specification without version numbers. The [changelog](https://velella.sh/ebb/spec/changelog/) records each change by date. The [schema compatibility epic](https://github.com/velella-sh/ebb/issues/841) tracks enforcement work.

### ELF-VERSION-01

The specification MUST NOT carry a version number. It is identified by its canonical address, `https://velella.sh/ebb/spec/`, and each change is recorded by date in the changelog. Wire formats retain their declared identifiers. For example, a registry declares `schemaVersion: "ebb.registry.v2"` and a bundle declares its version in `manifest.schemaVersion`. A JSON Schema document uses `$schema` for the JSON Schema dialect and `$id` for its schema identity. An instance includes a `$schema` pointer only where its own contract permits one. A standalone rule inherits its schema from the registry or distribution it came from.

### ELF-VERSION-02

A change to the specification or its schemas MUST preserve compatibility with conforming readers and MUST keep previously accepted documents valid. Removing a field, narrowing an enum, adding a required field, tightening a type or pattern, and removing a permitted extension are breaking schema changes when they reject a previously accepted document. Changing a previously valid document's meaning is also breaking. An additive change must fit an extension point a conforming reader can already process or ignore. A breaking change MUST introduce a new wire format identifier, such as `ebb.registry.v3`, instead of changing an existing one.

### ELF-VERSION-03

A producer of the specification MUST record a deprecation in the changelog before a later wire format identifier replaces the deprecated contract. Release CI MUST check schema compatibility against the last published package release and require a deprecation notice for a breaking change. The deployed [schema evolution report](https://velella.sh/ebb/schema-evolution/) compares the current package schemas against the last tagged package release. The [schema compatibility epic](https://github.com/velella-sh/ebb/issues/841) tracks the deprecation register.

The announcement and replacement belong to separate releases. A notice first published with the replacement is too late. The release numbers identify packages, while the specification keeps its canonical address.

### ELF-VERSION-04

A producer MAY add an object-valued `x-<name>` extension in a position that permits it. An extension MUST agree with the rule's required fields. A core consumer MUST ignore an extension it does not understand. A consumer claiming an extension profile must apply the additional profile requirements.

### ELF-VERSION-05

The proposed schema comparison records changes as breaking when they remove an accepted value or a published contract address, additive when they expand the accepted contract, and editorial when they affect only annotations. An undecidable change is unknown and requires semantic review before it can pass a compatibility gate. For example, a new branch in `oneOf` can overlap an existing branch and reject documents that previously matched exactly once.
