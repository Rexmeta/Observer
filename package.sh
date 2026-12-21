#!/bin/bash
set -eu
cd "$(dirname "$0")"
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
with ZipFile('Observer.zip','w',compression=ZIP_DEFLATED) as z:
 for pat in ['*.py','*.ts','*.tsx','*.css','*.json','*.sh','*.bat','*.html','*.md','.env.example','.gitignore','models.sha256','requirements.*','public/audio.js','public/yunet.onnx','examples/**/*.mjs','captures/[0-9]*.png','captures/scope.png','captures/facial.png','captures/evidence.png','captures/youtube-tab.png','captures/dashboard.png','captures/result.png','captures/cue.png','captures/observation.png','tests/*.mjs','captures/home.png','captures/closeup.png','captures/group.png','docs/*','tests/**/*.py','tests/*.sh','examples/**/*.py','examples/**/*.md']:
  for path in Path('.').glob(pat):
   if path.is_file():z.write(path,Path('Observer')/path)
PY
