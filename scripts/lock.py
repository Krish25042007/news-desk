"""Password lock for the site data.

Every data file the page reads is encrypted with AES-256-GCM, using a key made
from your password (PBKDF2-SHA256). The page asks for the password and decrypts
in your browser. Without the password the files are unreadable, even though the
web address itself is public.

The password comes from the SITE_PASSWORD environment variable (a GitHub secret).
Spaces or line breaks before or after it are ignored, here and on the lock screen.
If it is not set, files are written unencrypted (only for testing on your computer).

One fixed salt for the whole site lets the browser keep the derived key (as a key it cannot read back
out) instead of the password, so a phone stays unlocked without storing the password anywhere.
600,000 PBKDF2 rounds is OWASP's current advice for PBKDF2-SHA256.
"""
import base64
import json
import os

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ITERATIONS = 600_000
SALT = base64.b64decode("Hm53K204w9n2hT+75xXlPQ==")  # public by design; it only stops ready made tables
_keys = {}


def _raw_password():
    return os.environ.get("SITE_PASSWORD", "")


def password():
    return _raw_password().strip()


def has_stray_spaces():
    """True when the secret was saved with spaces or line breaks around it."""
    return _raw_password() != password()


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
    data = AESGCM(_key(pw, SALT)).encrypt(iv, json.dumps(obj, ensure_ascii=False).encode(), None)
    b = lambda x: base64.b64encode(x).decode()  # noqa: E731
    return {"locked": 1, "iter": ITERATIONS, "salt": b(SALT), "iv": b(iv), "data": b(data)}


def _open(obj, pw):
    d = lambda x: base64.b64decode(x)  # noqa: E731
    salt, n = d(obj["salt"]), obj.get("iter")
    key = _key(pw, salt) if n == ITERATIONS else PBKDF2HMAC(hashes.SHA256(), 32, salt, n).derive(pw.encode())
    return json.loads(AESGCM(key).decrypt(d(obj["iv"]), d(obj["data"]), None))


def is_current(obj):
    """Locked with today's salt and rounds (older files get re-locked by build.py)."""
    return is_locked(obj) and obj.get("iter") == ITERATIONS and obj.get("salt") == base64.b64encode(SALT).decode()


def opens_with_password(obj):
    """True if the file opens with the trimmed password the page uses."""
    try:
        _open(obj, password())
        return True
    except Exception:
        return False


def unseal(obj):
    if not is_locked(obj):
        return obj
    pw = password()
    if not pw:
        raise RuntimeError("Data is locked but SITE_PASSWORD is not set")
    try:
        return _open(obj, pw)
    except Exception:
        if not has_stray_spaces():
            raise
        # saved by an older version that kept the stray spaces
        return _open(obj, _raw_password())
