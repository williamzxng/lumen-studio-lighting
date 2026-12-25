#!/bin/sh
set -eu
BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
data=$(mktemp)
trap 'rm -f "$data"' EXIT
node scripts/rig-data.mjs "${3:-thumbs}" > "$data"
"$BLENDER" -b --factory-startup --python-exit-code 1 -P scripts/thumbnails.py -- "$1" "$data" "${2:-public/looks}" "${3:-thumbs}"
