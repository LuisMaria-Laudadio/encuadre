#!/usr/bin/env bash
# Baja MediaPipe Tasks Vision y los modelos (pose, objetos y caras) a ./vendor para que la app
# funcione sin depender de un CDN (útil para probar offline o en una red cerrada).
# Si vendor/ está vacío, la app usa el CDN de jsDelivr y el bucket de Google.
set -euo pipefail
VERSION="1.2.3"
cd "$(dirname "$0")"
mkdir -p vendor
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
(cd "$tmp" && npm pack "@mediapipe/tasks-vision@${VERSION}" --silent >/dev/null && tar xzf ./*.tgz)
cp "$tmp/package/vision_bundle.mjs" "$tmp/package/vision_bundle.js" vendor/
mkdir -p vendor/wasm
cp "$tmp/package/wasm/vision_wasm_internal.js" "$tmp/package/wasm/vision_wasm_internal.wasm" vendor/wasm/
curl -fsSL -o vendor/pose_landmarker_lite.task \
  https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
curl -fsSL -o vendor/efficientdet_lite0.tflite \
  https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite
curl -fsSL -o vendor/blaze_face_short_range.tflite \
  https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite
echo "Listo: $(du -sh vendor | cut -f1) en vendor/"
