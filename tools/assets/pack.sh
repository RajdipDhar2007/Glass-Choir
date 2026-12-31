#!/bin/sh
# Compresses the baked models for the web (needs @gltf-transform/cli): pack.sh <bake dir> <public dir>
set -e
mkdir -p "$2/models"
for n in head songbird seal alligator elephant cat spermwhale; do
  gltf-transform meshopt "$1/$n.glb" "$2/models/$n.glb" --level high
done
gltf-transform meshopt "$1/chapel.glb" "$2/models/chapel.glb" --level high
cp "$1/chapel.json" src/world/chapel.json
