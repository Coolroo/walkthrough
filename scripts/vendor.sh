#!/bin/sh
# vendor.sh <dir>: build the package and copy what npm would publish (the
# `files` in package.json, and package.json) into <dir>, for an app that
# uses a local build before a release is on npm (a `file:` dependency).
set -eu
dest=${1:?usage: scripts/vendor.sh <dir>}
cd "$(dirname "$0")/.."
npm run build >/dev/null
rm -rf "$dest"
mkdir -p "$dest"
cp -R dist README.md LICENSE "$dest"/
# package.json as npm would publish it for a consumer: no scripts and no
# development dependencies, which a `file:` install would otherwise pull in.
node -e '
const p = require("./package.json");
delete p.devDependencies;
delete p.scripts;
process.stdout.write(JSON.stringify(p, null, 2) + "\n");
' > "$dest/package.json"
echo "vendored $(node -p "require('./package.json').version") into $dest"
