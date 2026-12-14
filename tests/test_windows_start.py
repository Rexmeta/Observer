from pathlib import Path
from unittest.mock import patch
import hashlib
import io
import os
import windows_start as launcher


def test_model_download_and_repair(tmp_path):
    payload = b'test model content'
    expected = hashlib.sha256(payload).hexdigest()
    (tmp_path / 'models.sha256').write_text(f'{expected}  models/model.bin\n')
    with patch.object(launcher, 'ROOT', tmp_path), patch.object(launcher.urllib.request, 'urlopen', side_effect=lambda *args, **kwargs: io.BytesIO(payload)):
        assert launcher.models() == []
        assert (tmp_path / 'models/model.bin').read_bytes() == payload
        assert launcher.models(check_only=True) == []
        (tmp_path / 'models/model.bin').write_bytes(b'corrupt')
        assert launcher.models(check_only=True) == ['models/model.bin']
        assert launcher.models() == []


def test_env_values_are_data(tmp_path, monkeypatch):
    envfile = tmp_path / '.env'
    envfile.write_text("PORT=3210\nREST_KEYS='{\"client\":\"token\"}'\nPRODUCT=Observer Test\n", encoding='utf-8')
    for key in ('PORT', 'REST_KEYS', 'PRODUCT'):
        monkeypatch.delenv(key, raising=False)
    launcher.load_environment(envfile)
    assert os.environ['PORT'] == '3210'
    assert os.environ['REST_KEYS'] == '{"client":"token"}'
    assert os.environ['PRODUCT'] == 'Observer Test'
