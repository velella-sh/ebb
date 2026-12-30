// Removes the documentation examples `app record` collects from the recording's two manifests.
const fs = require("node:fs");
const edit = (file, change) => {
  const path = `rust/app-cases/${file}`;
  const json = JSON.parse(fs.readFileSync(path, "utf8"));
  change(json);
  fs.writeFileSync(path, `${JSON.stringify(json)}\n`);
};
edit("rust-anything.json", (j) => {
  j.recorded = j.recorded.filter((name) => !name.startsWith("example-"));
});
edit("rust-anything.cases.json", (j) => {
  for (const name in j.cases) if (name.startsWith("example-")) delete j.cases[name];
});
