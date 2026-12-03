export default {
  contractVersion: 1,
  name: "signed-release",
  inputs: ["paste"],
  async run(input, context) {
    const bytes = await context.data("data-releases.json");
    const releases = JSON.parse(new TextDecoder().decode(bytes));
    const release = releases.find(({ dataVersion }) => dataVersion === input.text.trim());
    if (!release) {
      return { status: "no-data", message: "No signed release found.", records: [] };
    }
    return {
      status: "ok",
      message: "Signed release found.",
      records: [{ version: release.dataVersion, source: release.releaseUrl }],
    };
  },
};
