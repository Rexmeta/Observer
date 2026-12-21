#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
export HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1
if [[ -f .env ]];then set -a;source .env;set +a;fi
for name in ffmpeg ffprobe;do command -v "$name" >/dev/null;done
if [[ ! -f .venv/installed ]] || ! cmp -s requirements.txt .venv/installed;then
 if command -v uv >/dev/null;then
  [[ -d .venv ]] || uv venv --python 3.12
  uv pip install -r requirements.txt
 else
  python3 -m venv .venv
  .venv/bin/python -m pip install -r requirements.txt
 fi
 cp requirements.txt .venv/installed
fi
if [[ ! -f node_modules/installed ]] || ! cmp -s package-lock.json node_modules/installed;then
 npm ci --no-audit --no-fund
 cp package-lock.json node_modules/installed
fi
if [[ ! -f .models-attempted || models.sha256 -nt .models-attempted ]];then
 ./models.sh || echo "모델 일부 없음. ./models.sh 로 재시도하세요."
 touch .models-attempted
fi
cp -r node_modules/@mediapipe/tasks-vision/wasm public/
npm run build
exec .venv/bin/python server.py
