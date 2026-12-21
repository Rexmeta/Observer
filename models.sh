#!/bin/bash
set -eu
cd "$(dirname "$0")"
mkdir -p public models
while read -r digest file; do
 if [[ -f "$file" ]] && echo "$digest  $file" | sha256sum --check --status;then continue;fi
 if [[ ${1:-} == --check ]]; then echo "Missing or invalid: $file";exit 1;fi
 case "$file" in
 public/mobileone_s0_gaze.onnx) url="https://github.com/yakhyo/gaze-estimation/releases/download/weights/mobileone_s0_gaze.onnx";;
 public/yunet.onnx) url="https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2026may.onnx";;
 public/*) m=$(basename "$file" .task); url="https://storage.googleapis.com/mediapipe-models/${m%_lite}/$m/float16/1/$m.task";;
 models/*) url="https://huggingface.co/Systran/faster-whisper-tiny/resolve/main/${file#models/}";;
 esac
 curl --retry 2 -fLsS "$url" -o "$file.part" && echo "$digest  $file.part"|sha256sum -c - && mv "$file.part" "$file" || echo "Unavailable: $file"
done < models.sha256
sha256sum -c models.sha256
