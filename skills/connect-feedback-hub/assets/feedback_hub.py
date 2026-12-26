import base64
import hashlib
import hmac
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

MAX_BODY = 10 * 1024 * 1024
PATH = re.compile(r"(?:feedback|notifications)(?:/[A-Za-z0-9_-]+)*")
LOOPBACK = ("127.0.0.1", "localhost", "::1")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def failure(status, code, message):
    return status, {"Content-Type": "application/json", "Cache-Control": "no-store"}, json.dumps({"error": {"code": code, "message": message}}).encode()


class FeedbackHub:
    def __init__(self, url, project, secret):
        address = urlsplit(url)
        if address.scheme != "https" and not (address.scheme == "http" and address.hostname in LOOPBACK):
            raise ValueError("FEEDBACK_HUB_URL은 HTTPS 또는 이 PC의 주소여야 합니다.")
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", project) or len(secret.encode()) < 32:
            raise ValueError("FEEDBACK_HUB_PROJECT와 FEEDBACK_HUB_SECRET을 확인해 주세요.")
        self.url, self.project, self._secret = url.rstrip("/"), project, secret.encode()
        handlers = [NoRedirect()] + ([urllib.request.ProxyHandler({})] if address.hostname in LOOPBACK else [])
        self._opener = urllib.request.build_opener(*handlers)

    @classmethod
    def load(cls, env_file=".env"):
        values, path = {}, Path(env_file)
        if path.is_file():
            for line in path.read_text(encoding="utf-8").splitlines():
                name, _, value = line.partition("=")
                values[name.strip()] = value.strip().strip("\"'")
        found = [os.environ.get(name) or values.get(name) for name in ("FEEDBACK_HUB_URL", "FEEDBACK_HUB_PROJECT", "FEEDBACK_HUB_SECRET")]
        return cls(*found) if all(found) else None

    def token(self, user_id, expires_at=None):
        now = int(time.time())
        expires = now + 300 if expires_at is None else min(now + 300, int(expires_at))
        encode = lambda data: base64.urlsafe_b64encode(data).rstrip(b"=")
        claims = {"iss": self.project, "aud": "feedback-hub", "sub": str(user_id), "iat": now, "exp": expires, "project_key": self.project}
        message = b".".join(encode(json.dumps(part, separators=(",", ":")).encode()) for part in ({"alg": "HS256", "typ": "JWT"}, claims))
        return (message + b"." + encode(hmac.digest(self._secret, message, hashlib.sha256))).decode()

    def forward(self, method, path, query, headers, body=b""):
        if method not in ("GET", "POST", "PATCH") or not PATH.fullmatch(path):
            return failure(404, "NOT_FOUND", "요청한 경로를 찾을 수 없습니다.")
        if len(body) > MAX_BODY:
            return failure(413, "TOO_LARGE", "요청이 너무 큽니다.")
        sent = {name: headers[name] for name in ("authorization", "content-type", "x-feedback-reviewed") if headers.get(name)}
        if not sent.get("authorization", "").startswith("Bearer "):
            return failure(401, "UNAUTHENTICATED", "로그인이 필요합니다.")
        request = urllib.request.Request(f"{self.url}/api/v1/{path}{'?' + query if query else ''}", body or None, sent, method=method)
        try:
            response = self._opener.open(request, timeout=60)
        except urllib.error.HTTPError as error:
            response = error
        except OSError:
            return failure(503, "HUB_UNAVAILABLE", "피드백 서버에 연결하지 못했습니다.")
        with response:
            kept = {name: response.headers[name] for name in ("Content-Type", "Retry-After") if response.headers.get(name)}
            return response.status, {**kept, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}, response.read()
