"""Windows launcher. Run with the Python 3.12 launcher from the project root."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
VENV_PYTHON = ROOT / '.venv' / 'Scripts' / 'python.exe'


def checked(command):
    print('>', subprocess.list2cmdline([str(x) for x in command]), flush=True)
    subprocess.run([str(x) for x in command], check=True)


def checksum(path):
    digest = hashlib.sha256()
    with path.open('rb') as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def models(check_only=False):
    missing = []
    for line in (ROOT / 'models.sha256').read_text(encoding='utf-8').splitlines():
        expected, name = line.split(None, 1)
        name = name.strip()
        path = ROOT / name
        if path.is_file() and checksum(path) == expected:
            print(f'OK {name}', flush=True)
            continue
        if check_only:
            missing.append(name)
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        if name == 'public/mobileone_s0_gaze.onnx':
            url = 'https://github.com/yakhyo/gaze-estimation/releases/download/weights/mobileone_s0_gaze.onnx'
        elif name == 'public/yunet.onnx':
            url = 'https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2026may.onnx'
        elif name.startswith('public/'):
            model = path.stem
            family = model.removesuffix('_lite')
            url = f'https://storage.googleapis.com/mediapipe-models/{family}/{model}/float16/1/{model}.task'
        else:
            url = f'https://huggingface.co/Systran/faster-whisper-tiny/resolve/main/{path.name}'
        partial = path.with_name(path.name + '.part')
        try:
            print(f'Downloading {name}...', flush=True)
            with urllib.request.urlopen(url, timeout=90) as response, partial.open('wb') as output:
                shutil.copyfileobj(response, output)
            if checksum(partial) != expected:
                raise ValueError('SHA-256 mismatch')
            partial.replace(path)
        except (OSError, ValueError) as error:
            print(f'Model unavailable: {name}: {error}', file=sys.stderr, flush=True)
            missing.append(name)
        finally:
            partial.unlink(missing_ok=True)
    return missing


def load_environment(path):
    if not path.exists():
        return
    import re
    for number, line in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key.strip()):
            raise ValueError(f'Invalid .env line {number}')
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        os.environ[key.strip()] = value


def main():
    if '--check-models' in sys.argv:
        missing = models(check_only=True)
        if missing:
            print('Missing or invalid: ' + ', '.join(missing), file=sys.stderr)
        return int(bool(missing))
    if '--download-models' in sys.argv:
        return int(bool(models()))
    if sys.version_info[:2] != (3, 12):
        raise RuntimeError('Python 3.12 (64-bit) is required. Use py -3.12 windows_start.py.')
    if sys.platform != 'win32':
        raise RuntimeError('This launcher is for Windows. Use ./run.sh on Linux.')
    for executable in ('ffmpeg', 'ffprobe', 'npm'):
        if not shutil.which(executable):
            raise RuntimeError(f'{executable} was not found on PATH. Install the prerequisites described in README.md, then open a new terminal.')
    load_environment(ROOT / '.env')
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
    requirements = (ROOT / 'requirements.txt').read_bytes()
    marker = ROOT / '.venv' / 'installed'
    if not VENV_PYTHON.is_file():
        checked([sys.executable, '-m', 'venv', str(ROOT / '.venv')])
    if not marker.is_file() or marker.read_bytes() != requirements:
        checked([VENV_PYTHON, '-m', 'pip', 'install', '-r', 'requirements.txt'])
        marker.write_bytes(requirements)
    package_lock = (ROOT / 'package-lock.json').read_bytes()
    node_marker = ROOT / 'node_modules' / 'installed'
    if not node_marker.is_file() or node_marker.read_bytes() != package_lock:
        checked([shutil.which('npm'), 'ci', '--no-audit', '--no-fund'])
        node_marker.write_bytes(package_lock)
    attempted = ROOT / '.models-attempted'
    if not attempted.exists() or (ROOT / 'models.sha256').stat().st_mtime > attempted.stat().st_mtime:
        missing = models()
        if missing:
            print('Some models are unavailable. Retry with py -3.12 windows_start.py --download-models.', flush=True)
        attempted.touch()
    shutil.copytree(ROOT / 'node_modules' / '@mediapipe' / 'tasks-vision' / 'wasm', ROOT / 'public' / 'wasm', dirs_exist_ok=True)
    checked([shutil.which('npm'), 'run', 'build'])
    print('Open http://127.0.0.1:' + os.environ.get('PORT', '3000') + '/', flush=True)
    return subprocess.call([str(VENV_PYTHON), 'server.py'])


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f'Observer failed to start: {error}', file=sys.stderr)
        sys.exit(1)
