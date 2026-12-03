---
title: Predicted dates
description: Optional planning estimates, ranges and confidence.
layout: doc
permalink: /spec/1.0/predictions/
---

The optional `ebb.prediction.v1` profile records predictions as separate objects. The rule's `deadline` describes its event. A prediction's `predictedEnd` carries a point `date`, inclusive `low` and `high` calendar-day bounds, and a `precision` field that determines how to display the point estimate. [Prediction wire format](https://velella.sh/ebb/formats/prediction.v1/) · [Rule object](https://velella.sh/ebb/spec/1.0/rule/)

### ELF-PREDICT-01

A consumer that displays an estimate MUST label it as predicted, include its range and confidence, and reserve the announced-date label for dates established by authoritative evidence. The Ruby 3.4 example describes a prediction even though it includes a point date of 3 April 2028. [Registry example](https://github.com/velella-sh/ebb/blob/main/registry/tables/predictions.json)

### ELF-PREDICT-02

A consumer MUST exclude predictions from lifecycle verdicts. When authoritative evidence supplies a date, the producer MUST publish it through the reviewed rule process and suppress the competing estimate for the covered versions. An announced rule for all releases in a line removes the estimate for the line. An announced rule for a subset suppresses the estimate for queried versions in that subset.

### ELF-PREDICT-03

A consumer that displays a prediction MUST put its range and confidence beside the estimate and use the point's display precision. For Ruby 3.4, the displayed estimate is “Predicted April 2028 (26 March to 23 April 2028, low confidence).”

## Two confidence vocabularies

A rule can carry `confidence` as `confirmed`, `likely` or `tentative`, with a `confidenceNote` explaining the claim. Prediction confidence uses `high`, `medium` and `low`. A prediction records the component and release-line range, estimate and bounds, evidence, and model and data versions. The `policy` method applies documented support policy to known or planned releases. The `cadence` method draws on observed release lifetimes. A consumer can read the evidence without reproducing the model.
