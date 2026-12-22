#!/bin/bash
# Tyyppitarkistus: TypeScript tarkistaa src/-hakemiston JavaScriptin JSDoc-tyyppeineen (tsc --noEmit).
# Vain kehitystyökalu (lukittu versio, package-lock.json); sovellus julkaistaan sellaisenaan ilman käännösvaihetta.
set -euo pipefail
cd "$(dirname "$0")/../tools/typecheck"
[ -d node_modules ] || npm ci --no-audit --no-fund --silent
npx --no-install tsc -p . && echo "Tyyppitarkistus: ei virheitä"
