#!/usr/bin/env python3
"""Free lottery — 免费的大屏数字随机抽奖应用。"""
from __future__ import annotations

import base64
import io
import ipaddress
import json
import locale
import math
import mimetypes
import os
import posixpath
import queue
import re
import secrets
import hashlib
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

if getattr(sys, "frozen", False):
    BASE_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
else:
    BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = (BASE_DIR / "public").resolve()


def compute_asset_version() -> str:
    """按静态文件内容生成版本号，用于让长时间打开的大屏/手机端自动感知页面更新。"""
    digest = hashlib.sha256()
    try:
        files = sorted(p for p in PUBLIC_DIR.rglob("*") if p.is_file() and "__pycache__" not in p.parts)
        for path in files:
            digest.update(str(path.relative_to(PUBLIC_DIR)).encode("utf-8"))
            digest.update(b"\0")
            digest.update(path.read_bytes())
    except Exception:
        return "dev"
    return digest.hexdigest()[:12]


def default_data_dir() -> Path:
    configured = os.environ.get("LOTTERY_DATA_DIR")
    if configured:
        return Path(configured)
    if getattr(sys, "frozen", False):
        if os.name == "nt":
            base = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA") or str(Path.home())
            return Path(base) / "FreeLottery" / "data"
        return Path.home() / ".local" / "share" / "free-lottery" / "data"
    return BASE_DIR / "data"


ASSET_VERSION = compute_asset_version()
DATA_DIR = default_data_dir().resolve()
DB_PATH = DATA_DIR / "lottery.db"
HOST = os.environ.get("LOTTERY_HOST", "127.0.0.1")
PORT = int(os.environ.get("LOTTERY_PORT", "8788"))
LOCAL_APP_MODE = os.environ.get("LOTTERY_LOCAL_APP", "").strip().lower() in ("1", "true", "yes", "on")

MAX_NUMBERS = 5000
MAX_NAME_LENGTH = 40
MAX_DIGITS = 12
MAX_DRAW_COUNT = 20
MAX_TITLE_LEN = 24
MAX_BODY_BYTES = 256 * 1024
MAX_IMPORT_BODY_BYTES = 4 * 1024 * 1024
MAX_EXCEL_BYTES = 2 * 1024 * 1024
MAX_EXCEL_ROWS = MAX_NUMBERS + 1
MAX_EXCEL_COLS = 60
MAX_EXCEL_SHEETS = 20
MAX_XLSX_UNCOMPRESSED = 32 * 1024 * 1024
MAX_XLSX_MEMBER = 14 * 1024 * 1024

DEFAULT_TEXTS = {
    "brand": "Free lottery",
    "brandSub": "免费大屏随机抽奖",
    "eventTitle": "幸运抽奖",
    "idleEmptyEyebrow": "等待开始",
    "idleEmptyText": "等待号码",
    "idleEmptySub": "手机端配对后录入号码池",
    "idleReadyEyebrow": "准备就绪",
    "idleReadyText": "待揭晓",
    "idleReadySub": "请在手机端开始抽奖",
    "rollingEyebrow": "正在抽取",
    "rollingSubSingle": "",
    "rollingSubMulti": "同时抽取 {count} 个号码",
    "rollingSubSequential": "挨个抽取 · 第 {index}/{total} 个",
    "revealedEyebrow": "恭喜中奖",
    "revealedSubSingle": "第 {round} 次抽取",
    "revealedSubMulti": "第 {round} 次抽取 · {count} 个号码",
    "revealedSubSequential": "第 {round} 次抽取 · {count}/{total} 个",
    "pairEyebrow": "手机配对码",
    "pairPath": "",
    "pairWaiting": "等待配对",
    "pairConnected": "手机已连接",
    "pairConnectedMulti": "{count} 台手机已连接",
    "statPoolLabel": "号码池",
    "statRemainLabel": "剩余",
    "statDrawnLabel": "已抽",
    "recentLabel": "最近中奖",
    "fullscreenEnter": "全屏",
    "fullscreenExit": "退出全屏",
}

TEXT_LIMITS = {
    "brand": ("品牌名称", 24),
    "brandSub": ("品牌副标", 24),
    "eventTitle": ("活动标题", MAX_TITLE_LEN),
    "idleEmptyEyebrow": ("未设置眉标", 20),
    "idleEmptyText": ("未设置待机大字", 20),
    "idleEmptySub": ("未设置提示", 60),
    "idleReadyEyebrow": ("就绪眉标", 20),
    "idleReadyText": ("就绪待机大字", 20),
    "idleReadySub": ("就绪提示", 60),
    "rollingEyebrow": ("滚动眉标", 20),
    "rollingSubSingle": ("单号滚动副标", 60),
    "rollingSubMulti": ("多号滚动副标", 60),
    "rollingSubSequential": ("挨个滚动副标", 60),
    "revealedEyebrow": ("中奖眉标", 20),
    "revealedSubSingle": ("单号中奖副标", 60),
    "revealedSubMulti": ("多号中奖副标", 60),
    "revealedSubSequential": ("挨个揭晓副标", 60),
    "pairEyebrow": ("配对码标题", 20),
    "pairPath": ("配对路径", 80),
    "pairWaiting": ("等待配对文字", 20),
    "pairConnected": ("已连接文字", 24),
    "pairConnectedMulti": ("多台已连接文字", 30),
    "statPoolLabel": ("号码池标签", 16),
    "statRemainLabel": ("剩余标签", 16),
    "statDrawnLabel": ("已抽标签", 16),
    "recentLabel": ("最近中奖标签", 20),
    "fullscreenEnter": ("全屏按钮文字", 16),
    "fullscreenExit": ("退出全屏文字", 16),
}

DEFAULT_COLORS = {
    "bg": "#f5f5f7",
    "surface": "#ffffff",
    "ink": "#0b0c0f",
    "muted": "#6e6e73",
    "accent": "#b78a3e",
}

DEFAULT_VISIBILITY = {
    "brand": True,
    "title": True,
    "pair": True,
    "eyebrow": True,
    "idleText": True,
    "heroSub": True,
    "statPool": True,
    "statRemain": True,
    "statDrawn": True,
    "recent": True,
    "fullscreen": True,
    "connectWifi": LOCAL_APP_MODE,
    "connectIp": LOCAL_APP_MODE,
    "connectQr": LOCAL_APP_MODE,
}

HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
SESSION_TTL_SECONDS = 7 * 24 * 3600
PAIR_WINDOW_SECONDS = 300
PAIR_MAX_FAILS = 30

SESSION_LOCK = threading.RLock()
RANGE_RE = re.compile(r"(\d{1,12})\s*(?:-|~|—|–|至)\s*(\d{1,12})")
SPLIT_RE = re.compile(r"[\s,，、;；]+")
CODE_RE = re.compile(r"^\d{6}$")
SESSION_ROUTE_RE = re.compile(r"^/api/sessions/([A-Za-z0-9_-]+)/(state|events|action|unpair)$")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def now_ms() -> int:
    return int(time.time() * 1000)


def default_display(title: str | None = None) -> dict:
    return {
        "texts": {**DEFAULT_TEXTS, "eventTitle": DEFAULT_TEXTS["eventTitle"] if title is None else title},
        "colors": dict(DEFAULT_COLORS),
        "visibility": dict(DEFAULT_VISIBILITY),
    }


def normalize_hex_color(value) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not HEX_COLOR_RE.match(text):
        return None
    raw = text[1:].lower()
    if len(raw) == 3:
        raw = "".join(ch * 2 for ch in raw)
    return f"#{raw}"


def normalize_display(raw, title: str | None = None) -> dict:
    """补齐缺失项并清洗旧数据，保证大屏配置结构完整。"""
    result = default_display(title)
    if not isinstance(raw, dict):
        return result
    raw_texts = raw.get("texts")
    if isinstance(raw_texts, dict):
        for key in DEFAULT_TEXTS:
            if key not in raw_texts or not isinstance(raw_texts[key], str):
                continue
            cleaned = " ".join(raw_texts[key].strip().split())
            result["texts"][key] = cleaned[:TEXT_LIMITS[key][1]]
    if result["texts"]["rollingSubSequential"] == "逐个抽取 · 第 {index}/{total} 个":
        result["texts"]["rollingSubSequential"] = DEFAULT_TEXTS["rollingSubSequential"]
    raw_colors = raw.get("colors")
    if isinstance(raw_colors, dict):
        for key in DEFAULT_COLORS:
            color = normalize_hex_color(raw_colors.get(key))
            if color:
                result["colors"][key] = color
    raw_visibility = raw.get("visibility")
    if isinstance(raw_visibility, dict):
        for key in DEFAULT_VISIBILITY:
            if isinstance(raw_visibility.get(key), bool):
                result["visibility"][key] = raw_visibility[key]
    return result


def apply_display_update(current_display, incoming) -> dict:
    if not isinstance(incoming, dict):
        raise ApiError(400, "invalid_display", "大屏设置格式不正确")
    result = normalize_display(current_display)
    if "texts" in incoming:
        texts = incoming["texts"]
        if not isinstance(texts, dict):
            raise ApiError(400, "invalid_display", "文字设置格式不正确")
        for key, value in texts.items():
            if key not in DEFAULT_TEXTS:
                raise ApiError(400, "invalid_display", "包含不支持的文字设置")
            label, limit = TEXT_LIMITS[key]
            if not isinstance(value, str):
                raise ApiError(400, "invalid_display_text", f"{label}格式不正确")
            cleaned = " ".join(value.strip().split())
            if len(cleaned) > limit:
                raise ApiError(400, "display_text_too_long", f"{label}不能超过 {limit} 个字符")
            result["texts"][key] = cleaned
    if "colors" in incoming:
        colors = incoming["colors"]
        if not isinstance(colors, dict):
            raise ApiError(400, "invalid_display", "颜色设置格式不正确")
        for key, value in colors.items():
            if key not in DEFAULT_COLORS:
                raise ApiError(400, "invalid_display", "包含不支持的颜色设置")
            color = normalize_hex_color(value)
            if not color:
                raise ApiError(400, "invalid_display_color", "颜色格式不正确，请使用 #RRGGBB")
            result["colors"][key] = color
    if "visibility" in incoming:
        visibility = incoming["visibility"]
        if not isinstance(visibility, dict):
            raise ApiError(400, "invalid_display", "显示设置格式不正确")
        for key, value in visibility.items():
            if key not in DEFAULT_VISIBILITY:
                raise ApiError(400, "invalid_display", "包含不支持的显示设置")
            if not isinstance(value, bool):
                raise ApiError(400, "invalid_display_visibility", "显示设置格式不正确")
            result["visibility"][key] = value
    return result


NETWORK_CACHE_LOCK = threading.Lock()
NETWORK_CACHE = {"ts": 0.0, "base": None}


def _run_quiet(args, timeout: float = 2.2) -> str:
    kwargs = {
        "stdout": subprocess.PIPE,
        "stderr": subprocess.DEVNULL,
        "timeout": timeout,
    }
    if sys.platform.startswith("win"):
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.run(args, **kwargs)
    raw = proc.stdout or b""
    encodings = []
    try:
        encodings.append(locale.getpreferredencoding(False))
    except Exception:
        pass
    if sys.platform.startswith("win"):
        encodings.extend(["mbcs", "gb18030"])
    encodings.extend(["utf-8", "utf-16"])
    for enc in encodings:
        if not enc:
            continue
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("utf-8", errors="ignore")


def detect_wifi_name() -> str:
    if sys.platform.startswith("win"):
        try:
            out = _run_quiet(["netsh", "wlan", "show", "interfaces"])
            for line in out.splitlines():
                if ":" not in line:
                    continue
                key, value = line.split(":", 1)
                if key.strip().upper() == "SSID":
                    name = value.strip()
                    if name:
                        return name
        except Exception:
            pass
        return ""
    if sys.platform == "darwin":
        try:
            out = _run_quiet([
                "/System/Library/PrivateFrameworks/Apple80211.framework/Versions/Current/Resources/airport",
                "-I",
            ])
            for line in out.splitlines():
                m = re.match(r"^\s*SSID:\s*(.+)$", line)
                if m and m.group(1).strip():
                    return m.group(1).strip()
        except Exception:
            pass
        try:
            out = _run_quiet(["networksetup", "-getairportnetwork", "en0"])
            if ":" in out:
                name = out.split(":", 1)[1].strip()
                if name and "not associated" not in name.lower():
                    return name
        except Exception:
            pass
        return ""
    for cmd in (["iwgetid", "-r"], ["nmcli", "-t", "-f", "active,ssid", "dev", "wifi"]):
        try:
            out = _run_quiet(cmd).strip()
            if cmd[0] == "iwgetid":
                if out:
                    return out.splitlines()[0].strip()
            else:
                for line in out.splitlines():
                    if line.startswith("yes:"):
                        name = line[4:].strip()
                        if name:
                            return name
        except Exception:
            continue
    return ""


def is_hotspot_ip(ip: str) -> bool:
    return str(ip or "").startswith("192.168.137.")


def detect_network_adapters() -> list[tuple[str, str]]:
    """返回 (网卡名称, IPv4) 列表，用于优先选择手机热点网卡。"""
    adapters: list[tuple[str, str]] = []
    if sys.platform.startswith("win"):
        try:
            out = _run_quiet(["ipconfig"])
            current = ""
            for line in out.splitlines():
                stripped = line.strip()
                if not stripped:
                    continue
                if not line[0].isspace() and stripped.endswith((":", "：")):
                    current = stripped.rstrip(":：").strip()
                    continue
                match = re.search(r"IPv4[^:：]*[:：]\s*([0-9]+(?:\.[0-9]+){3})", stripped)
                if match and current:
                    adapters.append((current, match.group(1)))
        except Exception:
            pass
        return adapters
    if sys.platform.startswith("linux"):
        try:
            out = _run_quiet(["ip", "-o", "-4", "addr", "show"])
            for line in out.splitlines():
                match = re.match(r"^\d+:\s+([^:\s]+).*?\binet\s+([0-9]+(?:\.[0-9]+){3})/", line)
                if match:
                    adapters.append((match.group(1), match.group(2)))
        except Exception:
            pass
    return adapters


def detect_local_ips() -> list[str]:
    raw: list[tuple[str, str]] = []
    try:
        for name, ip in detect_network_adapters():
            raw.append((str(name or ""), str(ip or "")))
    except Exception:
        pass
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(("8.8.8.8", 80))
            raw.append(("", probe.getsockname()[0]))
        finally:
            probe.close()
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            raw.append(("", str(info[4][0])))
    except Exception:
        pass

    virtual_terms = (
        "vethernet", "hyper-v", "vmware", "virtualbox", "vbox", "wsl", "docker",
        "tailscale", "zerotier", "loopback", "bluetooth", "蓝牙", "virtual",
    )
    hotspot_terms = (
        "本地连接*", "local area connection*", "wi-fi direct", "wifi direct",
        "microsoft wi-fi direct", "热点", "hotspot", "tether",
    )

    def rank(name: str, ip: str) -> tuple[int, int]:
        lname = name.lower()
        if is_hotspot_ip(ip) or any(term in lname for term in hotspot_terms):
            return (0, 0)
        if any(term in lname for term in virtual_terms):
            return (8, 0)
        if any(term in lname for term in ("wlan", "wi-fi", "wifi", "无线局域网", "wireless")):
            return (1, 0)
        if any(term in lname for term in ("以太网", "ethernet", "eth", "en0", "enp")):
            return (2, 0)
        if ip.startswith("192.168."):
            return (3, 0)
        if ip.startswith("10."):
            return (4, 0)
        if re.match(r"^172\.(1[6-9]|2\d|3[01])\.", ip):
            return (5, 0)
        return (6, 0)

    entries: list[tuple[int, int, str]] = []
    seen: set[str] = set()
    for idx, (name, ip) in enumerate(raw):
        try:
            addr = ipaddress.ip_address(ip)
        except Exception:
            continue
        if not isinstance(addr, ipaddress.IPv4Address):
            continue
        if addr.is_loopback or addr.is_link_local or addr.is_multicast or addr.is_unspecified:
            continue
        if ip in seen:
            continue
        seen.add(ip)
        score, order = rank(name, ip)
        entries.append((score, order, idx, ip))
    entries.sort(key=lambda item: (item[0], item[1], item[2]))
    return [item[3] for item in entries]


def network_snapshot() -> dict:
    now = time.time()
    with NETWORK_CACHE_LOCK:
        base = NETWORK_CACHE["base"]
        if base is not None and now - float(NETWORK_CACHE["ts"] or 0) < 3.0:
            return dict(base)
    wifi = detect_wifi_name()
    ips = detect_local_ips()
    primary = ips[0] if ips else "127.0.0.1"
    base = {
        "wifi": wifi,
        "ips": ips,
        "ip": primary,
        "port": int(PORT),
        "localApp": LOCAL_APP_MODE,
        "hotspot": bool(ips and any(is_hotspot_ip(ip) for ip in ips)),
    }
    with NETWORK_CACHE_LOCK:
        NETWORK_CACHE["ts"] = now
        NETWORK_CACHE["base"] = dict(base)
    return base


def sanitize_base_path(raw: str) -> str:
    text = str(raw or "").strip()
    if not text or len(text) > 200:
        return "/"
    if not text.startswith("/") or "//" in text or "\\" in text or ".." in text:
        return "/"
    if not re.fullmatch(r"/[A-Za-z0-9._~\-/]*", text):
        return "/"
    if not text.endswith("/"):
        parent = text.rsplit("/", 1)[0]
        text = (parent or "") + "/"
    return text or "/"


def build_network_payload(headers, base_path: str = "", public_path: str = "") -> dict:
    base = network_snapshot()
    control_url = ""
    public_env = os.environ.get("LOTTERY_PUBLIC_URL", "").strip()
    routed_path = sanitize_base_path(base_path) if base_path else sanitize_base_path(public_path)
    if public_env:
        if "/control" in public_env:
            control_url = public_env
        else:
            control_url = public_env.rstrip("/") + "/control"
    else:
        host = (headers.get("Host", "") if headers else "") or ""
        referer = (headers.get("Referer", "") if headers else "") or ""
        ref = urlparse(referer)
        proto = ((headers.get("X-Forwarded-Proto", "") if headers else "") or "").split(",")[0].strip().lower()
        if proto not in ("http", "https"):
            proto = ref.scheme if ref.scheme in ("http", "https") else "http"
        host_name = host.split(":")[0].strip("[]").lower()
        port = int(base["port"])
        port_part = "" if port in (80, 443) else f":{port}"
        if base["localApp"] or host_name in ("", "localhost", "127.0.0.1", "::1"):
            lan_ip = base.get("ip") or ""
            if lan_ip:
                control_url = f"http://{lan_ip}{port_part}{routed_path}control"
            else:
                control_url = f"http://127.0.0.1{port_part}{routed_path}control"
        else:
            url_host = ref.netloc if (ref.scheme and ref.netloc) else host
            if ref.netloc and ref.netloc != host:
                url_host = host
            path = routed_path
            if not base_path and not public_path:
                ref_path = ref.path or "/"
                if ref_path and ref_path.startswith("/"):
                    path = sanitize_base_path(ref_path)
            control_url = f"{proto}://{url_host}{path}control"
    payload = dict(base)
    payload["controlUrl"] = control_url
    payload["updatedAt"] = now_ms()
    return payload


def _xml_local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def _excel_column_index(ref: str) -> int | None:
    letters = ""
    for ch in str(ref or ""):
        if ch.isalpha():
            letters += ch
        else:
            break
    if not letters:
        return None
    idx = 0
    for ch in letters.upper():
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


def _excel_column_letter(index: int) -> str:
    n = int(index) + 1
    out = ""
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _excel_number_text(raw: str) -> str:
    text = str(raw or "").strip()
    if not text:
        return ""
    if re.fullmatch(r"-?\d+\.0+", text):
        return text.split(".", 1)[0]
    if re.fullmatch(r"-?\d+(?:\.\d+)?[eE][+-]?\d+", text):
        try:
            value = format(Decimal(text), "f")
            if "." in value:
                value = value.rstrip("0").rstrip(".")
            return value
        except (InvalidOperation, ValueError):
            return text
    return text


def _excel_shared_text(si) -> str:
    parts: list[str] = []

    def walk(el):
        for child in el:
            tag = _xml_local(child.tag)
            if tag == "rPh":
                continue
            if tag == "t":
                parts.append(child.text or "")
            else:
                walk(child)

    walk(si)
    return "".join(parts)


def parse_xlsx_workbook(data: bytes) -> list[dict]:
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except Exception:
        raise ApiError(400, "invalid_excel", "Excel 文件解析失败，请确认文件为 .xlsx 格式")
    with zf:
        infos = zf.infolist()
        if sum(max(0, info.file_size) for info in infos) > MAX_XLSX_UNCOMPRESSED:
            raise ApiError(400, "excel_too_large", "Excel 文件内容过大")
        member_map = {info.filename: info for info in infos}
        lower_map = {name.lower(): name for name in member_map}

        def read_xml(name: str):
            actual = name if name in member_map else lower_map.get(name.lower())
            if not actual:
                return None
            if member_map[actual].file_size > MAX_XLSX_MEMBER:
                raise ApiError(400, "excel_too_large", "Excel 工作表内容过大")
            raw = zf.read(actual)
            try:
                return ET.fromstring(raw)
            except ET.ParseError:
                raise ApiError(400, "invalid_excel", "Excel 文件解析失败，请确认文件为 .xlsx 格式")

        shared: list[str] = []
        ss_root = read_xml("xl/sharedStrings.xml")
        if ss_root is not None:
            for si in ss_root:
                if _xml_local(si.tag) == "si":
                    shared.append(_excel_shared_text(si))

        rel_map: dict[str, str] = {}
        rels_root = read_xml("xl/_rels/workbook.xml.rels")
        if rels_root is not None:
            for rel in rels_root:
                if _xml_local(rel.tag) != "Relationship":
                    continue
                rid = rel.attrib.get("Id", "")
                target = rel.attrib.get("Target", "")
                if not rid or not target:
                    continue
                target = target.replace("\\", "/")
                if target.startswith("/"):
                    resolved = target.lstrip("/")
                else:
                    resolved = posixpath.normpath(posixpath.join("xl", target))
                rel_map[rid] = resolved

        sheet_meta: list[tuple[str, str]] = []
        wb_root = read_xml("xl/workbook.xml")
        if wb_root is None:
            raise ApiError(400, "invalid_excel", "Excel 文件缺少工作簿信息")
        for el in wb_root.iter():
            if _xml_local(el.tag) != "sheet":
                continue
            name = el.attrib.get("name") or f"工作表{len(sheet_meta) + 1}"
            rid = ""
            for key, val in el.attrib.items():
                if key.endswith("}id") or key in ("r:id", "id"):
                    rid = val
                    break
            target = rel_map.get(rid) or f"xl/worksheets/sheet{len(sheet_meta) + 1}.xml"
            sheet_meta.append((name, target))
        if not sheet_meta:
            sheet_meta = [("Sheet1", "xl/worksheets/sheet1.xml")]
        if len(sheet_meta) > MAX_EXCEL_SHEETS:
            raise ApiError(400, "excel_too_many_sheets", f"工作表数量不能超过 {MAX_EXCEL_SHEETS} 个")

        def cell_value(cell, shared_strings: list[str]) -> str:
            ctype = cell.attrib.get("t", "")
            if ctype == "inlineStr":
                parts = [t.text or "" for t in cell.iter() if _xml_local(t.tag) == "t"]
                return "".join(parts)
            value = None
            for child in cell:
                if _xml_local(child.tag) == "v":
                    value = child.text
                    break
            if value is None:
                return ""
            if ctype == "s":
                try:
                    idx = int(value)
                except ValueError:
                    return ""
                return shared_strings[idx] if 0 <= idx < len(shared_strings) else ""
            if ctype == "b":
                return "TRUE" if value.strip() == "1" else "FALSE"
            if ctype == "e":
                return ""
            if ctype in ("str", "d"):
                return value
            return _excel_number_text(value)

        sheets: list[dict] = []
        for sheet_name, target in sheet_meta:
            root = read_xml(target)
            if root is None:
                continue
            rows_map: list[dict[int, str]] = []
            for row_el in root.iter():
                if _xml_local(row_el.tag) != "row":
                    continue
                cells: dict[int, str] = {}
                next_col = 0
                for cell in row_el:
                    if _xml_local(cell.tag) != "c":
                        continue
                    idx = _excel_column_index(cell.attrib.get("r", ""))
                    if idx is None:
                        idx = next_col
                    next_col = idx + 1
                    if idx >= MAX_EXCEL_COLS:
                        raise ApiError(400, "excel_too_many_columns", f"工作表“{sheet_name}”列数不能超过 {MAX_EXCEL_COLS} 列")
                    raw = cell_value(cell, shared)
                    cleaned = " ".join(str(raw).replace("\r", " ").replace("\n", " ").split())
                    if cleaned:
                        cells[idx] = cleaned[:MAX_NAME_LENGTH + 200]
                if not cells:
                    continue
                rows_map.append(cells)
                if len(rows_map) > MAX_EXCEL_ROWS:
                    raise ApiError(400, "excel_too_many_rows", f"工作表“{sheet_name}”行数不能超过 {MAX_EXCEL_ROWS} 行")
            if not rows_map:
                continue
            col_count = max(max(cells.keys()) + 1 for cells in rows_map)
            rows = [[cells.get(i, "") for i in range(col_count)] for cells in rows_map]
            first = rows[0] if rows else []
            columns = []
            for i in range(col_count):
                letter = _excel_column_letter(i)
                title = first[i] if i < len(first) and first[i] else f"列 {letter}"
                columns.append({"index": i, "letter": letter, "title": title})
            sheets.append({
                "name": sheet_name,
                "columns": columns,
                "columnCount": col_count,
                "rowCount": len(rows),
                "rows": rows,
            })
        if not sheets:
            raise ApiError(400, "empty_excel", "Excel 中没有可读取的数据")
        return sheets


def initial_state() -> dict:
    return {
        "title": "幸运抽奖",
        "display": default_display(),
        "poolType": "number",
        "numbers": [],
        "probabilityEnabled": False,
        "probabilities": {},
        "allowRepeat": False,
        "drawCount": 1,
        "revealMode": "together",
        "roundTarget": 0,
        "phase": "idle",
        "current": [],
        "winners": [],
        "drawSeq": 0,
        "revision": 0,
        "rollSeq": 0,
        "rollStartedAt": None,
        "updatedAt": now_ms(),
    }


def sanitize_probability_map(raw) -> dict[str, float]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, float] = {}
    for key, value in raw.items():
        if isinstance(value, bool):
            continue
        try:
            num = float(value)
        except Exception:
            continue
        if not math.isfinite(num) or num < 0 or num > 100:
            continue
        out[str(key)] = round(num, 2)
    return out


def normalize_state(state: dict) -> dict:
    """兼容旧数据：current 统一为号码数组，中奖记录补齐轮次 round。"""
    state.setdefault("title", "幸运抽奖")
    if not isinstance(state.get("title"), str):
        state["title"] = "幸运抽奖"
    state["display"] = normalize_display(state.get("display"), state["title"])
    pool_type = state.get("poolType", "number")
    state["poolType"] = "name" if pool_type == "name" else "number"
    state.setdefault("numbers", [])
    if not isinstance(state["numbers"], list):
        state["numbers"] = []
    state["numbers"] = [str(item) for item in state["numbers"]]

    enabled = state.get("probabilityEnabled", False)
    if not isinstance(enabled, bool):
        enabled = False
    cleaned_probs = sanitize_probability_map(state.get("probabilities"))
    items = state["numbers"]
    item_set = set(items)
    cleaned_probs = {item: cleaned_probs[item] for item in items if item in cleaned_probs}
    if enabled:
        if (
            not items
            or len(cleaned_probs) != len(item_set)
            or abs(sum(cleaned_probs.values()) - 100.0) > 0.011
        ):
            enabled = False
            cleaned_probs = {}
    else:
        cleaned_probs = {}
    state["probabilityEnabled"] = enabled
    state["probabilities"] = cleaned_probs

    state.setdefault("allowRepeat", False)
    draw_count = state.get("drawCount", 1)
    if isinstance(draw_count, bool) or not isinstance(draw_count, int):
        draw_count = 1
    state["drawCount"] = max(1, min(MAX_DRAW_COUNT, draw_count))
    reveal_mode = state.get("revealMode", "together")
    state["revealMode"] = reveal_mode if reveal_mode in ("together", "sequential") else "together"
    state.setdefault("phase", "idle")
    state.setdefault("winners", [])
    current = state.get("current")
    if current is None:
        state["current"] = []
    elif isinstance(current, str):
        state["current"] = [current]
    elif isinstance(current, list):
        state["current"] = [str(x) for x in current]
    else:
        state["current"] = []
    state.setdefault("revision", 0)
    state.setdefault("rollSeq", 0)
    state.setdefault("rollStartedAt", None)
    state.setdefault("updatedAt", now_ms())

    last_round = 0
    last_at = None
    for winner in state["winners"]:
        if not isinstance(winner, dict):
            continue
        rnd = winner.get("round")
        if isinstance(rnd, bool) or not isinstance(rnd, int) or rnd < 1:
            if last_round == 0 or winner.get("at") != last_at:
                last_round += 1
            winner["round"] = last_round
        else:
            last_round = max(last_round, rnd)
        last_at = winner.get("at")
    try:
        draw_seq = int(state.get("drawSeq", 0))
    except Exception:
        draw_seq = 0
    state["drawSeq"] = max(draw_seq, last_round)
    raw_target = state.get("roundTarget")
    if isinstance(raw_target, bool) or not isinstance(raw_target, int) or raw_target < 0:
        raw_target = None
    if raw_target is None:
        round_count = sum(1 for w in state["winners"] if int(w.get("round", 0)) == state["drawSeq"])
        if state["phase"] in ("rolling", "revealed") and state["drawSeq"] > 0:
            raw_target = round_count if (state["phase"] == "revealed" and round_count > 0) else state["drawCount"]
        else:
            raw_target = 0
    state["roundTarget"] = max(0, min(MAX_DRAW_COUNT, raw_target))
    return state


def parse_numbers(text) -> list[str]:
    if not isinstance(text, str):
        raise ApiError(400, "invalid_numbers", "号码内容格式不正确")
    if len(text) > 180_000:
        raise ApiError(400, "numbers_too_large", "号码内容过长")
    text = text.replace("\u3000", " ").replace("\xa0", " ").strip()
    if not text:
        return []
    text = RANGE_RE.sub(lambda m: f"{m.group(1)}-{m.group(2)}", text)
    tokens = [t for t in SPLIT_RE.split(text) if t]
    if not tokens:
        return []

    values: set[int] = set()
    width = 1
    for token in tokens:
        if "-" in token:
            parts = token.split("-")
            if len(parts) != 2 or not parts[0].isdigit() or not parts[1].isdigit():
                raise ApiError(400, "invalid_number", f"号码“{token}”格式不正确，仅支持数字与连续区间")
            start_s, end_s = parts
            if len(start_s) > MAX_DIGITS or len(end_s) > MAX_DIGITS:
                raise ApiError(400, "number_too_long", f"号码位数不能超过 {MAX_DIGITS} 位")
            start, end = int(start_s), int(end_s)
            if start > end:
                raise ApiError(400, "invalid_range", f"区间“{token}”的起始号码大于结束号码")
            count = end - start + 1
            if count > MAX_NUMBERS or len(values) + count > MAX_NUMBERS + 500:
                raise ApiError(400, "too_many_numbers", f"号码数量不能超过 {MAX_NUMBERS} 个")
            width = max(width, len(start_s), len(end_s))
            values.update(range(start, end + 1))
        else:
            if not token.isdigit():
                raise ApiError(400, "invalid_number", f"号码“{token}”格式不正确，仅支持数字与连续区间")
            if len(token) > MAX_DIGITS:
                raise ApiError(400, "number_too_long", f"号码位数不能超过 {MAX_DIGITS} 位")
            width = max(width, len(token))
            values.add(int(token))
        if len(values) > MAX_NUMBERS:
            raise ApiError(400, "too_many_numbers", f"号码数量不能超过 {MAX_NUMBERS} 个")
    return [str(n).zfill(width) for n in sorted(values)]


def parse_names(text) -> list[str]:
    if not isinstance(text, str):
        raise ApiError(400, "invalid_names", "名单内容格式不正确")
    if len(text) > 400_000:
        raise ApiError(400, "names_too_large", "名单内容过长")
    names: list[str] = []
    seen: set[str] = set()
    for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        name = " ".join(line.split())
        if not name:
            continue
        if len(name) > MAX_NAME_LENGTH:
            raise ApiError(400, "name_too_long", f"单个姓名不能超过 {MAX_NAME_LENGTH} 个字符")
        if name in seen:
            continue
        seen.add(name)
        names.append(name)
        if len(names) > MAX_NUMBERS:
            raise ApiError(400, "too_many_names", f"名单数量不能超过 {MAX_NUMBERS} 个")
    return names


def format_pool_text(state: dict) -> str:
    numbers = state.get("numbers", [])
    if state.get("poolType") == "name":
        return "\n".join(str(n) for n in numbers)
    return format_numbers(numbers)


def format_numbers(numbers: list[str]) -> str:
    if not numbers:
        return ""
    values = [int(n) for n in numbers]
    parts: list[str] = []
    i = 0
    while i < len(values):
        j = i
        while j + 1 < len(values) and values[j + 1] == values[j] + 1:
            j += 1
        if j - i >= 2:
            parts.append(f"{numbers[i]}-{numbers[j]}")
        else:
            parts.extend(numbers[i:j + 1])
        i = j + 1
    return "\n".join(parts)


def eligible_numbers(state: dict) -> list[str]:
    numbers = state.get("numbers", [])
    if state.get("allowRepeat"):
        return list(numbers)
    drawn = {w.get("number") for w in state.get("winners", [])}
    return [n for n in numbers if n not in drawn]


def round_winners(state: dict, round_no: int | None = None) -> list[dict]:
    rnd = int(state.get("drawSeq", 0)) if round_no is None else int(round_no)
    return [w for w in state.get("winners", []) if int(w.get("round", 0)) == rnd]


def is_partial_sequential(state: dict) -> bool:
    if state.get("revealMode") != "sequential":
        return False
    if state.get("phase") not in ("rolling", "revealed"):
        return False
    target = int(state.get("roundTarget") or 0)
    drawn = len(round_winners(state))
    return 0 < drawn < target


def sequential_candidates(state: dict) -> list[str]:
    """挨个抽取时当前轮次可用的号码：同一轮内不重复，允许重复中奖仅跨轮生效。"""
    numbers = state.get("numbers", [])
    round_no = int(state.get("drawSeq", 0))
    winners = state.get("winners", [])
    round_drawn = {w.get("number") for w in winners if int(w.get("round", 0)) == round_no}
    if state.get("allowRepeat"):
        return [n for n in numbers if n not in round_drawn]
    drawn = {w.get("number") for w in winners}
    return [n for n in numbers if n not in drawn]


def probability_weights(state: dict) -> dict[str, float] | None:
    if not state.get("probabilityEnabled"):
        return None
    probs = state.get("probabilities")
    if not isinstance(probs, dict) or not probs:
        return None
    return {str(k): float(v) for k, v in probs.items()}


def positive_probability_candidates(state: dict, candidates: list[str]) -> list[str]:
    weights = probability_weights(state)
    if weights is None:
        return list(candidates)
    return [item for item in candidates if float(weights.get(item, 0)) > 0]


def weighted_choice(candidates: list[str], weights: dict[str, float], rng=None) -> str | None:
    if not candidates:
        return None
    rng = rng or secrets.SystemRandom()
    total = 0.0
    for item in candidates:
        weight = float(weights.get(item, 0))
        if weight > 0:
            total += weight
    if total <= 0:
        return None
    cursor = rng.random() * total
    acc = 0.0
    last_positive = None
    for item in candidates:
        weight = float(weights.get(item, 0))
        if weight <= 0:
            continue
        last_positive = item
        acc += weight
        if cursor < acc:
            return item
    return last_positive


def weighted_sample_without_replacement(
    candidates: list[str], weights: dict[str, float], take: int
) -> list[str]:
    remaining = list(candidates)
    picked: list[str] = []
    rng = secrets.SystemRandom()
    while remaining and len(picked) < take:
        chosen = weighted_choice(remaining, weights, rng)
        if chosen is None:
            break
        picked.append(chosen)
        remaining.remove(chosen)
    return picked


def normalize_title(value) -> str:
    if not isinstance(value, str):
        raise ApiError(400, "invalid_title", "活动标题格式不正确")
    cleaned = " ".join(value.strip().split())
    if not cleaned:
        return "幸运抽奖"
    if len(cleaned) > MAX_TITLE_LEN:
        raise ApiError(400, "title_too_long", f"活动标题不能超过 {MAX_TITLE_LEN} 个字符")
    return cleaned


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


@contextmanager
def db_conn():
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA busy_timeout=5000")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    ensure_dirs()
    with db_conn() as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                code TEXT NOT NULL UNIQUE,
                screen_token TEXT NOT NULL,
                state_json TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_sessions_code ON sessions(code)")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS controllers (
                token TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_controllers_session ON controllers(session_id)")


def cleanup_expired(conn) -> None:
    cutoff = int(time.time()) - SESSION_TTL_SECONDS
    conn.execute("DELETE FROM controllers WHERE session_id IN (SELECT id FROM sessions WHERE updated_at < ?)", (cutoff,))
    conn.execute("DELETE FROM sessions WHERE updated_at < ?", (cutoff,))
    conn.execute("DELETE FROM controllers WHERE session_id NOT IN (SELECT id FROM sessions)")


class Broker:
    def __init__(self):
        self._lock = threading.Lock()
        self._subs: dict[str, dict[queue.Queue, tuple[str, str]]] = defaultdict(dict)

    def add(self, session_id: str, role: str, token: str) -> queue.Queue:
        q: queue.Queue = queue.Queue(maxsize=24)
        with self._lock:
            self._subs[session_id][q] = (role, token)
        return q

    def remove(self, session_id: str, q: queue.Queue) -> None:
        with self._lock:
            self._subs.get(session_id, {}).pop(q, None)
            if session_id in self._subs and not self._subs[session_id]:
                self._subs.pop(session_id, None)

    def kick(self, session_id: str, token: str) -> None:
        """Disconnect event streams bound to a specific token (used on unpair)."""
        targets: list[queue.Queue] = []
        with self._lock:
            subs = self._subs.get(session_id)
            if not subs:
                return
            for q, meta in list(subs.items()):
                if meta[1] == token:
                    targets.append(q)
                    subs.pop(q, None)
            if not subs:
                self._subs.pop(session_id, None)
        for q in targets:
            try:
                while True:
                    q.get_nowait()
            except queue.Empty:
                pass
            try:
                q.put_nowait(None)
            except queue.Full:
                pass

    def counts(self, session_id: str) -> dict:
        with self._lock:
            roles = [meta[0] for meta in self._subs.get(session_id, {}).values()]
        return {
            "screens": sum(1 for r in roles if r == "screen"),
            "controllers": sum(1 for r in roles if r == "controller"),
        }

    def fanout(self, session_id: str, payload: str) -> None:
        with self._lock:
            clients = list(self._subs.get(session_id, {}).keys())
        for q in clients:
            try:
                q.put_nowait(payload)
            except queue.Full:
                try:
                    q.get_nowait()
                    q.put_nowait(payload)
                except Exception:
                    pass


BROKER = Broker()


def build_public_state(conn, row) -> dict:
    state = normalize_state(json.loads(row["state_json"]))
    numbers = state["numbers"]
    winners = state["winners"]
    allow_repeat = bool(state["allowRepeat"])
    pool_type = state["poolType"]
    draw_count = int(state["drawCount"])
    reveal_mode = state["revealMode"]
    round_target = int(state["roundTarget"])
    round_drawn = len(round_winners(state))
    probs = state["probabilities"] if state["probabilityEnabled"] else {}

    def is_drawable(item: str) -> bool:
        return (not state["probabilityEnabled"]) or float(probs.get(item, 0)) > 0

    if allow_repeat:
        eligible_count = sum(1 for n in numbers if is_drawable(n))
    else:
        drawn = {w.get("number") for w in winners}
        eligible_count = sum(1 for n in numbers if n not in drawn and is_drawable(n))
    return {
        "id": row["id"],
        "code": row["code"],
        "title": state["title"],
        "display": state["display"],
        "poolType": pool_type,
        "localApp": LOCAL_APP_MODE,
        "numbersText": format_pool_text(state),
        "poolItems": numbers,
        "probabilityEnabled": bool(state["probabilityEnabled"]),
        "probabilities": probs,
        "width": max((len(n) for n in numbers), default=0),
        "allowRepeat": allow_repeat,
        "drawCount": draw_count,
        "revealMode": reveal_mode,
        "roundTarget": round_target,
        "roundDrawn": round_drawn,
        "partialRound": (
            reveal_mode == "sequential"
            and state["phase"] in ("rolling", "revealed")
            and 0 < round_drawn < round_target
        ),
        "phase": state["phase"],
        "current": state["current"],
        "winners": winners,
        "drawSeq": state["drawSeq"],
        "roundCount": state["drawSeq"],
        "revision": state["revision"],
        "rollSeq": state["rollSeq"],
        "rollStartedAt": state["rollStartedAt"],
        "updatedAt": state["updatedAt"],
        "poolCount": len(numbers),
        "drawnCount": len(winners),
        "eligibleCount": eligible_count,
        "online": BROKER.counts(row["id"]),
        "version": ASSET_VERSION,
    }


def publish_state(session_id: str) -> None:
    """Caller should hold SESSION_LOCK (RLock)."""
    with SESSION_LOCK:
        with db_conn() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if not row:
                return
            payload = json.dumps(build_public_state(conn, row), ensure_ascii=False, separators=(",", ":"))
        BROKER.fanout(session_id, payload)


def persist_state(conn, session_id: str, state: dict) -> None:
    conn.execute(
        "UPDATE sessions SET state_json = ?, updated_at = ? WHERE id = ?",
        (json.dumps(state, ensure_ascii=False, separators=(",", ":")), int(time.time()), session_id),
    )


def create_session() -> dict:
    with SESSION_LOCK:
        with db_conn() as conn:
            cleanup_expired(conn)
            code = ""
            for _ in range(100):
                candidate = str(secrets.randbelow(900_000) + 100_000)
                if not conn.execute("SELECT 1 FROM sessions WHERE code = ?", (candidate,)).fetchone():
                    code = candidate
                    break
            if not code:
                raise ApiError(503, "code_unavailable", "暂时无法生成配对码，请稍后重试")
            session_id = secrets.token_hex(8)
            screen_token = secrets.token_urlsafe(32)
            state = initial_state()
            now = int(time.time())
            conn.execute(
                "INSERT INTO sessions (id, code, screen_token, state_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (session_id, code, screen_token, json.dumps(state, ensure_ascii=False, separators=(",", ":")), now, now),
            )
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            return {
                "sessionId": session_id,
                "code": code,
                "screenToken": screen_token,
                "state": build_public_state(conn, row),
            }


def get_auth_role(conn, row, token: str) -> str | None:
    if not token:
        return None
    if secrets.compare_digest(token, row["screen_token"]):
        return "screen"
    found = conn.execute(
        "SELECT 1 FROM controllers WHERE token = ? AND session_id = ?", (token, row["id"])
    ).fetchone()
    return "controller" if found else None


def authorize(session_id: str, token: str, need_controller: bool = False):
    with SESSION_LOCK:
        with db_conn() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if not row:
                raise ApiError(404, "session_not_found", "抽奖会话不存在或已过期")
            role = get_auth_role(conn, row, token)
            if not role:
                raise ApiError(401, "unauthorized", "连接凭证无效，请重新配对")
            if need_controller and role != "controller":
                raise ApiError(403, "controller_only", "仅手机控制端可以执行该操作")
            return row, role


def pair_controller(code: str) -> dict:
    normalized = re.sub(r"[\s-]+", "", str(code or ""))
    if not CODE_RE.fullmatch(normalized):
        raise ApiError(400, "invalid_code", "请输入 6 位配对码")
    with SESSION_LOCK:
        with db_conn() as conn:
            cleanup_expired(conn)
            row = conn.execute("SELECT * FROM sessions WHERE code = ?", (normalized,)).fetchone()
            if not row:
                raise ApiError(404, "pair_not_found", "配对码不正确，请核对大屏上的 6 位数字")
            token = secrets.token_urlsafe(32)
            # 支持多台手机同时控制：新配对只追加控制凭证，不影响已配对设备。
            conn.execute(
                "INSERT INTO controllers (token, session_id, created_at) VALUES (?, ?, ?)",
                (token, row["id"], int(time.time())),
            )
            return {
                "sessionId": row["id"],
                "token": token,
                "code": normalized,
                "state": build_public_state(conn, row),
            }


def unpair_controller(session_id: str, token: str) -> dict:
    with SESSION_LOCK:
        with db_conn() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if not row:
                raise ApiError(404, "session_not_found", "抽奖会话不存在或已过期")
            role = get_auth_role(conn, row, token)
            if not role:
                raise ApiError(401, "unauthorized", "连接凭证无效，请重新配对")
            if role != "controller":
                raise ApiError(403, "controller_only", "仅手机控制端可以退出配对")
            # 多手机场控：只解除当前手机会话，不影响其他已配对手机。
            conn.execute("DELETE FROM controllers WHERE token = ? AND session_id = ?", (token, session_id))
        BROKER.kick(session_id, token)
        publish_state(session_id)
    return {"ok": True}


def apply_action(session_id: str, action: str, payload: dict) -> dict:
    with SESSION_LOCK:
        with db_conn() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if not row:
                raise ApiError(404, "session_not_found", "抽奖会话不存在或已过期")
            state = normalize_state(json.loads(row["state_json"]))
            changed = False

            if action == "start":
                if state["phase"] == "rolling":
                    return build_public_state(conn, row)
                is_name_pool = state.get("poolType") == "name"
                pool_label = "名单" if is_name_pool else "号码池"
                pool_unit = "姓名" if is_name_pool else "号码"
                if not state["numbers"]:
                    raise ApiError(409, "empty_pool", f"请先设置{pool_label}")
                mode = state["revealMode"]
                count = int(state["drawCount"])
                round_no = int(state.get("drawSeq", 0))
                target = int(state.get("roundTarget") or 0)
                continuing = mode == "sequential" and is_partial_sequential(state)
                if continuing:
                    need = target - len(round_winners(state))
                    candidates = sequential_candidates(state)
                else:
                    need = count
                    candidates = eligible_numbers(state)
                active_candidates = positive_probability_candidates(state, candidates)
                if len(active_candidates) < need:
                    if need == 1 and not active_candidates:
                        raise ApiError(409, "no_eligible", f"{pool_label}中已没有可抽{pool_unit}")
                    raise ApiError(409, "not_enough", f"可抽{pool_unit}不足，需要 {need} 个，当前仅剩 {len(active_candidates)} 个")
                if not continuing:
                    state["drawSeq"] = round_no + 1
                    state["roundTarget"] = count
                state["phase"] = "rolling"
                state["current"] = (
                    [w["number"] for w in round_winners(state)] if continuing else []
                )
                state["rollSeq"] = int(state.get("rollSeq", 0)) + 1
                state["rollStartedAt"] = now_ms()
                changed = True

            elif action == "pause":
                if state["phase"] != "rolling":
                    return build_public_state(conn, row)
                mode = state["revealMode"]
                if mode == "sequential":
                    round_no = int(state.get("drawSeq", 0))
                    if round_no <= 0:
                        round_no = 1
                        state["drawSeq"] = round_no
                    target = max(1, int(state.get("roundTarget") or state.get("drawCount") or 1))
                    state["roundTarget"] = target
                    drawn = round_winners(state)
                    candidates = sequential_candidates(state)
                    picked = None
                    if len(drawn) < target and candidates:
                        weights = probability_weights(state)
                        if weights is not None:
                            picked = weighted_choice(candidates, weights)
                        else:
                            picked = secrets.choice(candidates)
                    if picked is not None:
                        state["winners"].append({"number": picked, "at": now_ms(), "round": round_no})
                        numbers_now = [w["number"] for w in round_winners(state)]
                        state["current"] = numbers_now
                        # 挨个抽：每次暂停只锁定一个号码，未全部锁定前继续滚动。
                        state["phase"] = "revealed" if len(numbers_now) >= target else "rolling"
                    else:
                        drawn_now = round_winners(state)
                        state["phase"] = "revealed" if drawn_now else "idle"
                        state["current"] = [w["number"] for w in drawn_now] if drawn_now else []
                else:
                    eligible = eligible_numbers(state)
                    weights = probability_weights(state)
                    count = int(state.get("roundTarget") or state.get("drawCount"))
                    if weights is not None:
                        eligible = positive_probability_candidates(state, eligible)
                    take = min(count, len(eligible))
                    if take > 0:
                        rng = secrets.SystemRandom()
                        if weights is not None:
                            picked = weighted_sample_without_replacement(eligible, weights, take)
                        else:
                            picked = rng.sample(eligible, take)
                        if state.get("poolType") != "name":
                            picked.sort(key=int)
                        round_no = int(state.get("drawSeq", 0))
                        if round_no <= 0:
                            round_no = 1
                            state["drawSeq"] = round_no
                        drawn_at = now_ms()
                        for winner in picked:
                            state["winners"].append({"number": winner, "at": drawn_at, "round": round_no})
                        state["current"] = picked
                        state["phase"] = "revealed"
                    else:
                        state["phase"] = "idle"
                        state["current"] = []
                if state["phase"] != "rolling":
                    state["rollStartedAt"] = None
                changed = True

            elif action == "reset":
                has_work = bool(state["winners"]) or state["phase"] != "idle" or bool(state["current"])
                if not has_work:
                    return build_public_state(conn, row)
                state["phase"] = "idle"
                state["current"] = []
                state["winners"] = []
                state["drawSeq"] = 0
                state["roundTarget"] = 0
                state["rollStartedAt"] = None
                changed = True

            elif action == "undo":
                if state["phase"] == "rolling":
                    raise ApiError(409, "rolling", "滚动中无法撤销，请先暂停或重置")
                if not state["winners"]:
                    return build_public_state(conn, row)
                last_round = int(state.get("drawSeq", 0))
                while state["winners"] and int(state["winners"][-1].get("round", 0)) == last_round:
                    state["winners"].pop()
                remaining_round = int(state["winners"][-1].get("round", 0)) if state["winners"] else 0
                state["drawSeq"] = remaining_round
                if remaining_round > 0:
                    remaining_numbers = [
                        w["number"] for w in state["winners"] if int(w.get("round", 0)) == remaining_round
                    ]
                    state["current"] = remaining_numbers
                    state["roundTarget"] = len(remaining_numbers)
                    state["phase"] = "revealed"
                else:
                    state["current"] = []
                    state["roundTarget"] = 0
                    state["phase"] = "idle"
                state["rollStartedAt"] = None
                changed = True

            elif action == "updateSettings":
                if state["phase"] == "rolling":
                    raise ApiError(409, "rolling", "滚动中无法修改设置")
                new_state = json.loads(json.dumps(state))
                if "display" in payload:
                    new_state["display"] = apply_display_update(new_state.get("display"), payload["display"])
                    if isinstance(payload["display"], dict) and isinstance(payload["display"].get("texts"), dict) \
                            and "eventTitle" in payload["display"]["texts"]:
                        new_state["title"] = new_state["display"]["texts"]["eventTitle"] or DEFAULT_TEXTS["eventTitle"]
                if "title" in payload:
                    new_state["title"] = normalize_title(payload["title"])
                    new_state["display"]["texts"]["eventTitle"] = new_state["title"]
                if "allowRepeat" in payload:
                    if not isinstance(payload["allowRepeat"], bool):
                        raise ApiError(400, "invalid_repeat", "重复中奖设置格式不正确")
                    new_state["allowRepeat"] = payload["allowRepeat"]
                if "revealMode" in payload:
                    reveal_mode = payload["revealMode"]
                    if reveal_mode not in ("together", "sequential"):
                        raise ApiError(400, "invalid_reveal_mode", "抽奖方式格式不正确")
                    if is_partial_sequential(state) and reveal_mode != state["revealMode"]:
                        raise ApiError(409, "round_in_progress", "当前轮次尚未抽完，请先完成本轮或重置")
                    new_state["revealMode"] = reveal_mode
                if "drawCount" in payload:
                    draw_count = payload["drawCount"]
                    if isinstance(draw_count, bool) or not isinstance(draw_count, int):
                        raise ApiError(400, "invalid_draw_count", "每次抽取数量格式不正确")
                    if draw_count < 1 or draw_count > MAX_DRAW_COUNT:
                        raise ApiError(400, "invalid_draw_count", f"每次抽取数量需在 1 到 {MAX_DRAW_COUNT} 之间")
                    if draw_count != state["drawCount"] and is_partial_sequential(state):
                        raise ApiError(409, "round_in_progress", "当前轮次尚未抽完，请先完成本轮或重置")
                    new_state["drawCount"] = draw_count
                next_pool_type = state["poolType"]
                if "poolType" in payload:
                    pool_type_value = payload["poolType"]
                    if pool_type_value not in ("number", "name"):
                        raise ApiError(400, "invalid_pool_type", "奖池类型格式不正确")
                    next_pool_type = pool_type_value
                pool_type_changed = next_pool_type != state["poolType"]
                if "numbersText" in payload or pool_type_changed:
                    if "numbersText" in payload:
                        raw_text = payload["numbersText"]
                        numbers = parse_names(raw_text) if next_pool_type == "name" else parse_numbers(raw_text)
                    else:
                        numbers = []
                    new_state["poolType"] = next_pool_type
                    if numbers != state["numbers"] or pool_type_changed:
                        new_state["numbers"] = numbers
                        new_state["winners"] = []
                        new_state["current"] = []
                        new_state["drawSeq"] = 0
                        new_state["roundTarget"] = 0
                        new_state["phase"] = "idle"
                        new_state["rollStartedAt"] = None
                        new_state["probabilityEnabled"] = False
                        new_state["probabilities"] = {}
                if (("probabilityEnabled" in payload) or ("probabilities" in payload)) and is_partial_sequential(state):
                    raise ApiError(409, "round_in_progress", "当前轮次尚未抽完，请先完成本轮或重置")
                if "probabilityEnabled" in payload:
                    if not isinstance(payload["probabilityEnabled"], bool):
                        raise ApiError(400, "invalid_probability", "中奖概率开关格式不正确")
                    new_state["probabilityEnabled"] = payload["probabilityEnabled"]
                if "probabilities" in payload:
                    raw_probs = payload["probabilities"]
                    if not isinstance(raw_probs, dict):
                        raise ApiError(400, "invalid_probability", "中奖概率格式不正确")
                    if len(raw_probs) > MAX_NUMBERS + 100:
                        raise ApiError(400, "too_many_probabilities", "中奖概率项过多")
                    checked_probs: dict[str, float] = {}
                    for key, value in raw_probs.items():
                        if isinstance(value, bool) or not isinstance(value, (int, float)):
                            raise ApiError(400, "invalid_probability", f"“{key}”的中奖概率格式不正确")
                        num = float(value)
                        if not math.isfinite(num) or num < 0 or num > 100:
                            raise ApiError(400, "invalid_probability", f"“{key}”的中奖概率需在 0 到 100 之间")
                        checked_probs[str(key)] = round(num, 2)
                    new_state["probabilities"] = checked_probs
                else:
                    new_state["probabilities"] = sanitize_probability_map(new_state.get("probabilities"))
                if new_state.get("probabilityEnabled"):
                    items_now = list(new_state.get("numbers") or [])
                    if not items_now:
                        raise ApiError(400, "probability_empty_pool", "请先设置号码池或名单，再设置中奖概率")
                    incoming = new_state.get("probabilities") if isinstance(new_state.get("probabilities"), dict) else {}
                    if len(incoming) != len(items_now) or set(incoming.keys()) != set(items_now):
                        raise ApiError(400, "probability_items", "请为全部号码或姓名设置中奖概率")
                    total_prob = round(sum(float(incoming.get(item, 0)) for item in items_now), 2)
                    if total_prob != 100.0:
                        raise ApiError(400, "probability_sum", f"中奖概率合计必须为 100%，当前为 {total_prob:.2f}%")
                    new_state["probabilities"] = {
                        item: round(float(incoming.get(item, 0)), 2) for item in items_now
                    }
                else:
                    new_state["probabilities"] = {}
                comparable_old = {k: v for k, v in state.items() if k not in ("revision", "updatedAt")}
                comparable_new = {k: v for k, v in new_state.items() if k not in ("revision", "updatedAt")}
                if comparable_old == comparable_new:
                    return build_public_state(conn, row)
                state = new_state
                changed = True

            else:
                raise ApiError(400, "unknown_action", "不支持的操作")

            if changed:
                state["revision"] = int(state.get("revision", 0)) + 1
                state["updatedAt"] = now_ms()
                persist_state(conn, session_id, state)
                row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
                public = build_public_state(conn, row)
            else:
                public = build_public_state(conn, row)
        BROKER.fanout(session_id, json.dumps(public, ensure_ascii=False, separators=(",", ":")))
        return public


PAIR_ATTEMPTS: dict[str, list[float]] = {}
PAIR_ATTEMPTS_LOCK = threading.Lock()


def check_pair_rate(ip: str) -> None:
    now = time.time()
    with PAIR_ATTEMPTS_LOCK:
        recent = [t for t in PAIR_ATTEMPTS.get(ip, []) if now - t < PAIR_WINDOW_SECONDS]
        if len(recent) >= PAIR_MAX_FAILS:
            PAIR_ATTEMPTS[ip] = recent
            raise ApiError(429, "too_many_attempts", "尝试次数过多，请稍后再试")
        PAIR_ATTEMPTS[ip] = recent


def record_pair_failure(ip: str) -> None:
    now = time.time()
    with PAIR_ATTEMPTS_LOCK:
        recent = [t for t in PAIR_ATTEMPTS.get(ip, []) if now - t < PAIR_WINDOW_SECONDS]
        recent.append(now)
        PAIR_ATTEMPTS[ip] = recent[-PAIR_MAX_FAILS:]


def clear_pair_failures(ip: str) -> None:
    with PAIR_ATTEMPTS_LOCK:
        PAIR_ATTEMPTS.pop(ip, None)


class LotteryHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "FreeLottery/1.0"
    sys_version = ""
    disable_nagle_algorithm = True

    # Never write query strings (which may contain credentials) into logs.
    def log_request(self, code="-", size="-"):
        path = urlparse(getattr(self, "path", "")).path
        try:
            code_num = int(code)
        except Exception:
            code_num = 0
        if self.command == "POST" or code_num >= 400:
            sys.stderr.write(f"[lottery] {self.command} {path} -> {code}\n")

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[lottery] {fmt % args}\n")

    def _send_common_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "SAMEORIGIN")

    def send_json(self, status: int, obj: dict):
        data = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self._send_common_headers()
        self.end_headers()
        self.wfile.write(data)

    def send_error_json(self, status: int, code: str, message: str):
        self.send_json(status, {"ok": False, "error": {"code": code, "message": message}})

    def read_json(self, max_bytes: int = MAX_BODY_BYTES) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            raise ApiError(400, "bad_request", "请求格式不正确")
        if length > max_bytes:
            raise ApiError(413, "too_large", "请求内容过大")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            obj = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError(400, "bad_json", "请求格式不正确")
        if not isinstance(obj, dict):
            raise ApiError(400, "bad_json", "请求格式不正确")
        return obj

    def token_from_request(self, query: dict) -> str:
        auth = self.headers.get("Authorization", "")
        if auth.lower().startswith("bearer "):
            return auth[7:].strip()
        values = query.get("token") or []
        return values[0].strip() if values else ""

    def client_ip(self) -> str:
        forwarded = self.headers.get("X-Real-IP") or self.headers.get("X-Forwarded-For", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return self.client_address[0]

    def serve_file(self, file_path: Path):
        try:
            file_path = file_path.resolve()
            if not file_path.is_file() or PUBLIC_DIR not in file_path.parents:
                raise FileNotFoundError
            data = file_path.read_bytes()
        except Exception:
            self.send_error_json(404, "not_found", "页面不存在")
            return
        ctype = mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
            ctype += "; charset=utf-8"
        if file_path.suffix == ".html":
            data = data.replace(b"__ASSET_VERSION__", ASSET_VERSION.encode("ascii"))
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self._send_common_headers()
        self.end_headers()
        self.wfile.write(data)

    def handle_static(self, path: str):
        if path in ("/", "/index.html", "/screen"):
            self.serve_file(PUBLIC_DIR / "screen.html")
            return True
        if path in ("/control", "/control/", "/control.html"):
            self.serve_file(PUBLIC_DIR / "control.html")
            return True
        if path == "/favicon.ico":
            self.send_response(204)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True
        if path.startswith("/assets/"):
            rel = unquote(path[len("/assets/"):])
            if not rel or "/" in rel or "\\" in rel or rel.startswith("."):
                self.send_error_json(404, "not_found", "资源不存在")
                return True
            self.serve_file(PUBLIC_DIR / "assets" / rel)
            return True
        return False

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query, keep_blank_values=True)
        try:
            if path == "/api/health":
                self.send_json(200, {"ok": True, "time": now_ms(), "version": ASSET_VERSION})
                return
            if path == "/api/network":
                base_path = (query.get("base") or [""])[0]
                public_path = self.headers.get("X-Forwarded-Prefix", "") or ""
                self.send_json(200, {"ok": True, **build_network_payload(self.headers, base_path, public_path)})
                return

            match = SESSION_ROUTE_RE.fullmatch(path)
            if match:
                session_id, sub = match.group(1), match.group(2)
                if sub == "state":
                    token = self.token_from_request(query)
                    row, _role = authorize(session_id, token)
                    with SESSION_LOCK:
                        with db_conn() as conn:
                            self.send_json(200, {"ok": True, "state": build_public_state(conn, row)})
                    return
                if sub == "events":
                    token = self.token_from_request(query)
                    row, role = authorize(session_id, token)
                    self.stream_events(session_id, role, token)
                    return

            if path.startswith("/api/"):
                self.send_error_json(404, "not_found", "接口不存在")
                return

            if not self.handle_static(path):
                self.serve_file(PUBLIC_DIR / "screen.html")
        except ApiError as err:
            self.send_error_json(err.status, err.code, err.message)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            sys.stderr.write("[lottery] GET error:\n" + __import__("traceback").format_exc())
            self.send_error_json(500, "internal_error", "服务暂时不可用，请稍后重试")

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            if path == "/api/sessions":
                self.read_json()
                self.send_json(201, {"ok": True, **create_session()})
                return

            if path == "/api/import/excel":
                body = self.read_json(max_bytes=MAX_IMPORT_BODY_BYTES)
                data_b64 = body.get("dataBase64")
                if not isinstance(data_b64, str) or not data_b64.strip():
                    raise ApiError(400, "missing_excel", "请选择 Excel 文件")
                try:
                    raw = base64.b64decode("".join(data_b64.split()), validate=True)
                except Exception:
                    raise ApiError(400, "invalid_excel", "Excel 文件解析失败，请确认文件为 .xlsx 格式")
                if len(raw) > MAX_EXCEL_BYTES:
                    raise ApiError(413, "excel_too_large", "Excel 文件不能超过 2 MB")
                if raw.startswith(b"\xd0\xcf\x11\xe0"):
                    raise ApiError(400, "excel_legacy_unsupported", "暂不支持旧版 .xls，请另存为 .xlsx 后导入")
                if not zipfile.is_zipfile(io.BytesIO(raw)):
                    raise ApiError(400, "invalid_excel", "Excel 文件解析失败，请确认文件为 .xlsx 格式")
                sheets = parse_xlsx_workbook(raw)
                self.send_json(200, {
                    "ok": True,
                    "filename": str(body.get("filename") or ""),
                    "sheets": sheets,
                })
                return

            if path == "/api/pair":
                body = self.read_json()
                ip = self.client_ip()
                check_pair_rate(ip)
                try:
                    result = pair_controller(body.get("code"))
                except ApiError as err:
                    if err.status in (400, 404):
                        record_pair_failure(ip)
                    raise
                clear_pair_failures(ip)
                self.send_json(200, {"ok": True, **result})
                return

            match = SESSION_ROUTE_RE.fullmatch(path)
            if match and match.group(2) == "unpair":
                session_id = match.group(1)
                self.read_json()
                token = self.token_from_request(parse_qs(parsed.query, keep_blank_values=True))
                result = unpair_controller(session_id, token)
                self.send_json(200, result)
                return

            match = SESSION_ROUTE_RE.fullmatch(path)
            if match and match.group(2) == "action":
                session_id = match.group(1)
                body = self.read_json()
                token = self.token_from_request(parse_qs(parsed.query, keep_blank_values=True))
                authorize(session_id, token, need_controller=True)
                action = body.get("type")
                if not isinstance(action, str):
                    raise ApiError(400, "missing_action", "缺少操作类型")
                public = apply_action(session_id, action, body)
                self.send_json(200, {"ok": True, "state": public})
                return

            self.send_error_json(404, "not_found", "接口不存在")
        except ApiError as err:
            self.send_error_json(err.status, err.code, err.message)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            sys.stderr.write("[lottery] POST error:\n" + __import__("traceback").format_exc())
            self.send_error_json(500, "internal_error", "服务暂时不可用，请稍后重试")

    def stream_events(self, session_id: str, role: str, token: str):
        q = BROKER.add(session_id, role, token)
        self.close_connection = True
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache, no-transform")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Connection", "close")
            self._send_common_headers()
            self.end_headers()
            try:
                self.connection.settimeout(35)
            except OSError:
                pass
            self.wfile.write(b"retry: 1500\n\n")
            self.wfile.flush()

            # Presence change + initial snapshot.
            publish_state(session_id)
            while True:
                try:
                    payload = q.get(timeout=15)
                    if payload is None:
                        break
                    frame = f"event: state\ndata: {payload}\n\n".encode("utf-8")
                    self.wfile.write(frame)
                    self.wfile.flush()
                except queue.Empty:
                    # 命名心跳事件便于前端判断长连接是否仍然有效（SSE 注释不会触发 JS 事件）。
                    self.wfile.write(b"event: ping\ndata: {}\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError, OSError):
            pass
        finally:
            BROKER.remove(session_id, q)
            try:
                publish_state(session_id)
            except Exception:
                pass


class LotteryServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 128


def main():
    init_db()
    server = LotteryServer((HOST, PORT), LotteryHandler)
    sys.stderr.write(f"[lottery] listening on http://{HOST}:{PORT}, db={DB_PATH}\n")
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()