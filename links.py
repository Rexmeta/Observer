"""Public, single video imports. Keep signed URLs out of session data."""

import http.client
import ipaddress
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import proxy_bypass
from urllib.parse import parse_qs, urljoin, urlsplit
from typing import Literal
import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field
from core import root, create, edit, remove, upload, start

LIMIT = 1024**3


class Link(BaseModel, extra="forbid"):
    url: str = Field(min_length=1, max_length=8192)
    authorized: Literal[True]
    lang: Literal["en", "ko"] = "ko"


def parse(url):
    try:
        p = urlsplit(url)
        if (
            not p.hostname
            or p.scheme not in ("https", "http")
            or p.username is not None
            or p.port not in (None, 443 if p.scheme == "https" else 80)
            or "\\" in url
            or any(ord(c) < 33 or ord(c) == 127 for c in url)
        ):
            raise ValueError
        return p
    except ValueError:
        raise HTTPException(422, "invalid_link") from None


def youtube(url):
    p = parse(url)
    host = p.hostname.lower().rstrip(".")
    if host == "youtu.be":
        key = p.path.strip("/")
    elif host in {
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com",
        "www.youtube-nocookie.com",
    }:
        match = re.fullmatch(r"/(?:shorts|live|embed)/([\w-]+)/?", p.path)
        key = (
            match[1]
            if match
            else parse_qs(p.query).get("v", [""])[0]
            if p.path == "/watch"
            else ""
        )
    else:
        return None
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", key):
        raise HTTPException(422, "youtube_link")
    return key


def public_address(host):
    ips = [
        ipaddress.ip_address(a[4][0])
        for a in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    ]
    if not ips or any(
        not ip.is_global or ip.is_multicast or ip.is_reserved for ip in ips
    ):
        raise HTTPException(422, "private_address")
    return str(ips[0])


def copy_video(response, chunks, path, deadline):
    mime = response.get("content-type", "").split(";")[0].lower()
    if mime.startswith("text/") or mime in {
        "application/json",
        "application/vnd.apple.mpegurl",
    }:
        raise HTTPException(422, "direct_video")
    if int(response.get("content-length") or 0) > LIMIT:
        raise HTTPException(413, "link_size")
    with path.open("wb") as out:
        for chunk in chunks:
            if time.monotonic() > deadline:
                raise TimeoutError
            if out.tell() + len(chunk) > LIMIT:
                raise HTTPException(413, "link_size")
            if shutil.disk_usage(path.parent).free < 128 * 1024**2:
                raise HTTPException(507, "storage")
            out.write(chunk)


def direct(url, path):
    deadline = time.monotonic() + 600
    for _ in range(6):
        p = parse(url)
        host = p.hostname.encode("idna").decode()
        ip = public_address(host)
        if httpx.URL(url).raw_host.decode("ascii").lower() != host.lower():
            raise HTTPException(422, "invalid_link")
        url = p._replace(fragment="").geturl()
        proxy = os.environ.get(p.scheme + "_proxy") or os.environ.get(
            p.scheme.upper() + "_PROXY"
        )
        if proxy and not proxy_bypass(host):
            # A configured outbound proxy handles its own DNS and TLS routing.
            with httpx.stream(
                "GET",
                url,
                timeout=25,
                proxy=proxy,
                follow_redirects=False,
                headers={"Accept-Encoding": "identity"},
            ) as r:
                if r.is_redirect and "location" in r.headers:
                    url = urljoin(url, r.headers["location"])
                    continue
                if r.status_code != 200:
                    raise HTTPException(502, "source_denied")
                return copy_video(r.headers, r.iter_raw(1024**2), path, deadline)
        # Dial the validated address while retaining the original TLS server name.
        cls = (
            http.client.HTTPSConnection
            if p.scheme == "https"
            else http.client.HTTPConnection
        )
        conn = cls(host, timeout=25)
        conn._create_connection = lambda address, timeout, source_address: (
            socket.create_connection((ip, address[1]), timeout, source_address)
        )
        try:
            conn.request("GET", httpx.URL(url).raw_path.decode("ascii"))
            r = conn.getresponse()
            if r.status in (301, 302, 303, 307, 308) and r.getheader("location"):
                url = urljoin(url, r.getheader("location"))
                continue
            if r.status != 200:
                raise HTTPException(502, "source_denied")
            return copy_video(
                r.headers, iter(lambda: r.read(1024**2), b""), path, deadline
            )
        finally:
            conn.close()
    raise HTTPException(422, "redirect")


def youtube_file(key, folder):
    args = [
        sys.executable,
        "-I",
        "-m",
        "yt_dlp",
        "--ignore-config",
        "--no-plugin-dirs",
        "--no-playlist",
        "--no-cache-dir",
        "--js-runtimes",
        "node",
        "--no-progress",
        "--socket-timeout",
        "20",
        "--retries",
        "2",
        "--extractor-retries",
        "1",
        "--match-filter",
        "!is_live & !is_upcoming",
        "--max-filesize",
        str(LIMIT),
        "-f",
        "bv[protocol=https][height<=1080]+ba[protocol=https]/b[protocol=https][height<=1080]",
        "--merge-output-format",
        "mkv",
        "-o",
        "video.%(ext)s",
        "--",
        "https://www.youtube.com/watch?v=" + key,
    ]
    with subprocess.Popen(
        args, cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    ) as proc:
        deadline = time.monotonic() + 600
        try:
            while proc.poll() is None:
                if time.monotonic() > deadline:
                    raise TimeoutError
                if shutil.disk_usage(folder).free < 128 * 1024**2:
                    raise HTTPException(507, "storage")
                if sum(f.stat().st_size for f in folder.glob("*.part")) > LIMIT:
                    raise HTTPException(413, "link_size")
                time.sleep(0.25)
        finally:
            if proc.poll() is None:
                proc.kill()
    for ext in ("mp4", "webm", "mkv"):
        path = folder / ("video." + ext)
        if proc.returncode == 0 and path.is_file():
            if path.stat().st_size > LIMIT:
                raise HTTPException(413, "link_size")
            return path
    raise HTTPException(502, "youtube_unavailable")


def import_video(b: Link):
    key = youtube(b.url)
    try:
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            folder = Path(tmp).resolve()
            if key:
                path = youtube_file(key, folder)
                name = "YouTube · " + key
            else:
                path = folder / "direct"
                direct(b.url, path)
                name = (
                    parse(b.url).hostname + " · " + time.strftime("%Y-%m-%d %H.%M.%S")
                )
            sid = create(name)
            try:
                with edit(sid) as d:
                    d.update(lang=b.lang, sourceType="youtube" if key else "link")
                with path.open("rb") as f:
                    upload(sid, f)
                start(sid)
                return sid
            except Exception:
                remove(sid)
                raise
    except (
        OSError,
        ValueError,
        http.client.HTTPException,
        httpx.HTTPError,
        subprocess.SubprocessError,
    ):
        raise HTTPException(502, "link_unavailable") from None
