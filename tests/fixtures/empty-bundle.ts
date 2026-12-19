export function emptyBundle(version: string) {
  return {
    manifest: { version, schemaVersion: "ebb.data-bundle.v2" },
    files: {
      "registry/npm.json": {
        schemaVersion: "ebb.registry.v2",
        ecosystem: "npm",
        rules: [],
      },
    },
  };
}
