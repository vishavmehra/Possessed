#!/usr/bin/env bash
# Serialised Blender runner (one Blender process at a time across all agents).
# usage: run_blender.sh <script.py> [script args...]
LOCK="d:/Development/AI ML/Possessed/.blender.lock"
until mkdir "$LOCK" 2>/dev/null; do sleep 15; done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
"C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup --python "$1" -- "${@:2}"
