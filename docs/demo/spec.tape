# Run from the repository root after installing the adapters as in spec-demo.yml.
# Activate the Python environment and export EBB_DEMO_DIR before recording.
# Record with: vhs docs/demo/spec.tape
# The released adapters stay paired with the v0.2.1 vectors; upgrade both together.
Output "scratch/ebb-spec-demo.gif"

Set Shell "bash"
Set FontSize 14
Set Width 1000
Set Height 520
Set Theme "Catppuccin Frappe"
Set FontFamily "JetBrains Mono, Menlo, monospace"
Set Padding 20
Set TypingSpeed 20ms

Hide
Type `ebb_root=$PWD; cd "$EBB_DEMO_DIR"; ebb() { node "$ebb_root/dist/src/cli.js" "$@"; }`
Enter
Type `profiles=historical-projection,ebb.prediction.v1,purl-aliases`
Enter
Show

Type `cat > lifecycle.json <<'JSON'`
Enter
Type `{`
Enter
Type `  "$schema": "https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json",`
Enter
Type `  "component": "pkg:npm/example",`
Enter
Type `  "lines": [{ "versions": "vers:npm/>=2.0.0|<3.0.0", "endOfSupport": "2027-01-15" }]`
Enter
Type `}`
Enter
Type `JSON`
Enter
Sleep 1s

Type `ebb validate lifecycle.json`
Enter
Sleep 2s

Type `ebb conformance consumer --vectors released-vectors.json --schemes semver,npm,pep440,pypi --profiles "$profiles" --report python.json -- python conformance_adapter.py`
Enter
Sleep 2s

Type `ebb conformance consumer --vectors released-vectors.json --schemes semver,npm,golang,pep440,pypi --profiles "$profiles" --report go.json -- ./ebb-conformance`
Enter
Sleep 3s
