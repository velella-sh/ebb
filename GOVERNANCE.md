# Ebb Lifecycle Format governance

The repository owner approved this governance for the [Ebb Lifecycle Format](docs/spec/README.md) on 3 December 2026. [Approval record](https://github.com/velella-sh/ebb/issues/856) On 4 December 2026 the owner removed the required public comment window.

The specification maintainer is the single decision-making role. The maintainer classifies proposed changes, reviews feedback, and records the outcome and reason.

## Change classes

| Class | Effect |
| --- | --- |
| Editorial | Corrects explanation or presentation without changing requirements or meaning. |
| Additive | Adds a requirement or capability while preserving earlier conforming readers and accepted documents. |
| Breaking | Rejects an accepted document, changes its meaning, or requires an earlier conforming reader to change. |

Use the [format versioning requirements](docs/spec/1.0/versioning.md) and the [schema evolution guide](docs/schema-evolution.md) to evaluate compatibility. A change to prose can be normative when it changes how an implementation must behave.

## Review and decision

1. Open a public [specification change issue](.github/ISSUE_TEMPLATE/spec-change.yml) identifying the affected requirement, the problem, the proposed wording and the effect on readers.
2. For a normative change, create a [numbered proposal](docs/spec/proposals/README.md). Comments on the change issue are welcome, but there is no required comment period.
3. The specification maintainer decides the change and records the decision, reason and accepted wording or follow-up work in the proposal. An editorial correction can proceed through an ordinary documentation review.

## Licences

The proposed licence for specification text is [CC BY 4.0](LICENSE-DATA), subject to the repository owner's decision. Code remains [MIT](LICENSE).
