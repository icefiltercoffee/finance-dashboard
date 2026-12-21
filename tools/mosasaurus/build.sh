#!/bin/sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
source=${1:-"$HOME/Downloads/Cute Mosasaurus.glb"}
output=${2:-"$here/../../assets/mosasaurus/mosasaurus.glb"}
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}

work=$(mktemp -d "${TMPDIR:-/tmp}/finance-mosasaurus.XXXXXX")
cleanup() {
  if [ -f "$work/candidate.glb" ]; then
    printf 'Candidate retained at %s\n' "$work/candidate.glb"
  else
    rm -rf -- "$work"
  fi
}
trap cleanup EXIT

"$blender" -b --python-exit-code 1 --python "$here/build_mesh.py" -- "$source" "$work"
python3 "$here/pack_glb.py" "$source" "$work" "$work/candidate.glb"
bytes=$(wc -c < "$work/candidate.glb")
if [ "$bytes" -ge 2000000 ]; then
  printf 'Build measures %s bytes and exceeds the 2 MB limit.\n' "$bytes" >&2
  exit 1
fi
mkdir -p -- "$(dirname -- "$output")"
mv -- "$work/candidate.glb" "$output"
printf 'Built %s (%s bytes)\n' "$output" "$bytes"
