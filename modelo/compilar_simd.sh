#!/bin/sh
# Compila gusto_simd.c (clang con destino wasm32 y wasm-ld) y lo escribe en js/gusto.js.
set -e
cd "$(dirname "$0")/.."
clang --target=wasm32 -O3 -msimd128 -fno-builtin -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--import-memory -Wl,-z,stack-size=8192 -o /tmp/gusto.wasm modelo/gusto_simd.c
python3 - <<'PY'
import base64,re
b=base64.b64encode(open('/tmp/gusto.wasm','rb').read()).decode(); s=open('js/gusto.js').read()
s,n=re.subn(r"const SIMD = '[^']*';","const SIMD = '"+b+"';",s); assert n==1; open('js/gusto.js','w').write(s); print(len(b),'letras')
PY
