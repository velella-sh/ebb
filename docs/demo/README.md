# Terminal Demo Recording

This directory contains the automated terminal recording scripts for Ebb.

The [cold-start workflow](https://github.com/velella-sh/ebb/actions/workflows/quickstart-time.yml) records [`terminal.tape`](terminal.tape) using [VHS](https://github.com/charmbracelet/vhs) and the exact published npm tarball. The SVG is generated from the recorded terminal transcript.

## Recorded command

The tape starts in an empty directory, copies in the exact release tarball, and runs the CLI through `npx`. The expected verdict is `deprecated` and the expected exit code is 1.

```bash
npx -y --package ./ebb-release.tgz ebb check pkg:npm/request@2.88.2 # exit 1
```

## Re-recording Instructions

### Prerequisites

Install [VHS](https://github.com/charmbracelet/vhs):

```bash
# macOS
brew install vhs

# Linux / Debian / Ubuntu
sudo mkdir -p /etc/apt/keyrings
curl -fsSL https://repo.charm.sh/apt/gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/charm.gpg
echo "deb [signed-by=/etc/apt/keyrings/charm.gpg] https://repo.charm.sh/apt/ * *" | sudo tee /etc/apt/sources.list.d/charm.list
sudo apt update && sudo apt install vhs
```

### Build and Run

1. Build the local package:
   ```bash
   npm run build
   ```
2. Run VHS against the tape:
   ```bash
   npm pack @velella/ebb@0.2.1
   export EBB_QUICKSTART_TARBALL="$PWD/velella-ebb-0.2.1.tgz"
   vhs docs/demo/terminal.tape
   node dist/tools/bench/quickstart-time.js recording --out docs/demo/terminal.svg
   ```
3. Verify that the generated `docs/demo/terminal.svg` is under 2 MB.
