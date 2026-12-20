---
title: AI model retirement tracker
description: Track shutdown dates and successors for OpenAI, Anthropic, Google Gemini and Amazon Bedrock models. Subscribe to retirement calendars and Atom feeds.
permalink: /ai-models/
layout: list
list:
  collection: ai-models
  sort: order
  fields: [title, retirement, countdown, asOf, successors]
  columns:
    - field: title
      label: Model and region
    - field: retirement
      label: Shutdown
    - field: countdown
      label: Time to shutdown
    - field: asOf
      label: As of (UTC)
    - field: successors
      label: Successors
---

# AI model retirement tracker

Find your exact model ID and, for Bedrock, its region. Dates marked *earliest* are lower bounds. Models without a shutdown date appear last. Countdowns use the UTC date of the site build.

Calendars include dated shutdowns. Atom includes every covered model, ordered by evidence review date. When the site snapshot predates model coverage, each page identifies the Ebb package supplying its model data.

| Provider | Calendar | Atom |
| --- | --- | --- |
| OpenAI | [iCal](https://velella.sh/ebb/calendars/ai-models/openai-api.ics) | [Atom](https://velella.sh/ebb/feeds/models-openai-api.xml) |
| Anthropic | [iCal](https://velella.sh/ebb/calendars/ai-models/anthropic-api.ics) | [Atom](https://velella.sh/ebb/feeds/models-anthropic-api.xml) |
| Google Gemini | [iCal](https://velella.sh/ebb/calendars/ai-models/gemini-api.ics) | [Atom](https://velella.sh/ebb/feeds/models-gemini-api.xml) |
| Amazon Bedrock | [iCal](https://velella.sh/ebb/calendars/ai-models/aws-bedrock.ics) | [Atom](https://velella.sh/ebb/feeds/models-aws-bedrock.xml) |
