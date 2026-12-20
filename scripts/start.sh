#!/bin/bash
# Build MVV and serve the compiled docs/ directory locally.

set -euo pipefail

cd "${0%/*}/.." # Move to the top dir

npm run build

open_path="/"
if [[ -n "${ARGS:-}" ]]; then
    open_path="/?${ARGS}"
fi

npx live-server docs --port=11080 --open="${open_path}"
