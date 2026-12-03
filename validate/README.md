# Ebb Lifecycle Validation Action

Run the [lifecycle validator](https://velella.sh/ebb/validate/) after checking out your project and setting up Node.js 22 or newer.

```yaml
- uses: velella-sh/ebb/validate@v0.2.1
  with:
    path: lifecycle.json
```

Omit `path` to discover the declaration in the checkout. You can also pass a project directory or a Lifecycle Format registry JSON file. The action uses the exact npm package version recorded at its Git ref. It annotates invalid files with the file, line, and specification requirement and fails the step.
