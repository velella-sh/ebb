# Consumer adapter protocol

A runner starts the adapter as an executable with an argument list. For each vector, it sends one UTF-8 JSON object and a newline on stdin. The request keeps the vector's `id`, `spec`, inline `rules`, `query`, and optional applicability metadata and `predictions`. The runner keeps `expected` private.

For each input line write exactly one JSON object and a newline to stdout. Return `status`, `event`, `deadline` and `matchedRuleIds`, plus `prediction` when the request includes `predictions`. Use `null` for an unknown event, deadline or requested estimate. Send logs to stderr. Keep stdin open across queries and reset the evidence to the rules from each new request.

The bundled `ebb-js.mjs` adapts the installed Ebb package. The runner compares structured results, preserves array order and reports unexpected results or protocol errors. It gives each query five seconds by default.
