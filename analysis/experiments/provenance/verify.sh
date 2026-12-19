#!/usr/bin/env bash
# Run in a copy of the directory. Pass the absolute path of the baseline build.
set -euo pipefail
build=${1:?absolute path to built checkout}
npm ci --ignore-scripts
npm audit signatures --json --include-attestations > verified.json
node -e 'let r=require("./verified.json"); let v=r.verified.find(p=>p.name==="mootant"); if (r.invalid.length || r.missing.length || !v?.attestations?.provenance) process.exit(1);console.log(v.version,v.attestations)'
npm pack --ignore-scripts mootant@0.5.0
sha512sum mootant-0.5.0.tgz
tar -xzf mootant-0.5.0.tgz
find package -type f | wc -l
diff -qr "$build/dist" package/dist
