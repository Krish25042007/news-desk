"""Password lock for the site data.

Every data file the page reads is encrypted with AES-256-GCM, using a key made
from your password (PBKDF2-SHA256). The page asks for the password and decrypts
in your browser. Without the password the files are unreadable, even though the
web address itself is public.

The password comes from the SITE_PASSWORD environment variable (a GitHub secret).
If it is not set, files are written unencrypted (only for testing on your computer).
"""
import base64
import json
import os

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ITERATIONS = 250_000
_keys = {}
_run_salt = os.urandom(16)  # one salt per run, so the browser derives the key once per run


def password():
    return os.environ.get("SITE_PASSWORD", "")


def _key(pw, salt):
    k = (pw, salt)
    if k not in _keys:
        _keys[k] = PBKDF2HMAC(hashes.SHA256(), 32, salt, ITERATIONS).derive(pw.encode())
    return _keys[k]


def is_locked(obj):
    return isinstance(obj, dict) and obj.get("locked") == 1


def seal(obj):
    pw = password()
    if not pw:
        return obj
    iv = os.urandom(12)
    data = AESGCM(_key(pw, _run_salt)).encrypt(iv, json.dumps(obj, ensure_ascii=False).encode(), None)
    b = lambda x: base64.b64encode(x).decode()  # noqa: E731
    return {"locked": 1, "iter": ITERATIONS, "salt": b(_run_salt), "iv": b(iv), "data": b(data)}


def unseal(obj):
    if not is_locked(obj):
        return obj
    pw = password()
    if not pw:
        raise RuntimeError("Data is locked but SITE_PASSWORD is not set")
    d = lambda x: base64.b64decode(x)  # noqa: E731
    key = _key(pw, d(obj["salt"])) if obj.get("iter") == ITERATIONS else \
        PBKDF2HMAC(hashes.SHA256(), 32, d(obj["salt"]), obj["iter"]).derive(pw.encode())
    return json.loads(AESGCM(key).decrypt(d(obj["iv"]), d(obj["data"]), None))
