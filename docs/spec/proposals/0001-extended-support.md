---
title: 0001 · Separate extended support from other support boundaries
description: Record the release-candidate event model for extended support.
layout: doc
permalink: /spec/proposals/0001-extended-support/
---

## Summary

Record the semantics of `end-of-extended-support` and its place in a summary. [ELF-EVENT-01](https://velella.sh/ebb/spec/1.0/events/#elf-event-01) · [ELF-EVENT-03](https://velella.sh/ebb/spec/1.0/events/#elf-event-03) · [Event vocabulary issue](https://github.com/velella-sh/ebb/issues/878)

## Motivation

A product can lose standard support while a separately offered program still covers it. Reusing the standard-support date for paid or extended coverage would erase the distinction between those programs.

## Specification text

### Before

The original task to split support programs identified that one support boundary could not describe both programs. [Extended support work](https://github.com/velella-sh/ebb/issues/664)

### After

The core event vocabulary records the end of a separate program as `end-of-extended-support`. Its deadline is the end of that program, when known. A consumer that presents one summary ranks standard-support cessation above extended-support cessation and retains both applicable events. [Event meanings and precedence](https://velella.sh/ebb/spec/1.0/events/)

## Compatibility

Existing standard-support rules keep their meaning. Consumers need to distinguish the extended event and keep it available alongside their summary. The shared event vectors exercise that ordering. [Event and date vectors](https://github.com/velella-sh/ebb/issues/912)

## Comment window

Retrospective record. The source change records its review in the pull request.

## Decision

Recorded in the 1.0.0-rc.1 publication on 2026-12-02 UTC. Separate events let rules identify the applicable program and carry its own date and evidence. [Published change](https://github.com/velella-sh/ebb/pull/1134)
