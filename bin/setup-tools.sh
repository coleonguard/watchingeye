#!/bin/sh
# Install the optional outside crawlers beside the eye's output folder (default .watchingeye).
# qa-agent (MIT, Python) and Explorbot (Elastic License 2.0: a dev tool, never ship it). Both download packages.
set -eu
OUT="${WATCHINGEYE_OUT:-.watchingeye}"
mkdir -p "$OUT"
case "${1:-}" in
  qa-agent)
    # Pin Playwright to the version the sweep uses, so its browser download is shared.
    uv venv --python 3.12 "$OUT/venv"
    uv pip install --python "$OUT/venv/bin/python" qa-agent==0.3.1 "playwright==1.65.*"
    ;;
  explorbot)
    # Brings its own Node 24 (the node package). Set EXPLORBOT_AI_PROVIDER and that provider's key before a sweep.
    mkdir -p "$OUT/explorbot"
    (cd "$OUT/explorbot" && npm init -y >/dev/null && npm install explorbot@0.7.2 node@24)
    ;;
  *) echo "usage: setup-tools.sh qa-agent|explorbot" >&2; exit 2 ;;
esac
