# Ebb Lifecycle Format governance

This is proposed governance for the [Ebb Lifecycle Format](docs/spec/README.md), pending approval by the repository owner.

The specification maintainer is the single decision-making role. The maintainer classifies proposed changes, reviews public feedback, and records the outcome and reason.

## Change classes

| Class | Effect |
| --- | --- |
| Editorial | Corrects explanation or presentation without changing requirements or meaning. |
| Additive | Adds a requirement or capability while preserving earlier conforming readers and accepted documents. |
| Breaking | Rejects an accepted document, changes its meaning, or requires an earlier conforming reader to change. |

Use the [format versioning requirements](docs/spec/1.0/versioning.md) and the [schema evolution guide](docs/schema-evolution.md) to evaluate compatibility. A change to prose can be normative when it changes how an implementation must behave.

## Review and decision

1. Open a public [specification change issue](.github/ISSUE_TEMPLATE/spec-change.yml) identifying the affected requirement, the problem, the proposed wording and the effect on readers.
2. For a normative change, create a [numbered proposal](docs/spec/proposals/README.md) and keep the public comment window open for at least 14 days. Record its UTC opening and closing dates and link the public thread.
3. After the window, the specification maintainer addresses comments and records the decision, reason and accepted wording or follow-up work. An editorial correction can proceed through an ordinary documentation review.

## Licences

The proposed licence for specification text is [CC BY 4.0](LICENSE-DATA), subject to the repository owner's decision. Code remains [MIT](LICENSE).
