"""Free lottery 本地桌面启动器。

双击运行后启动本地服务、打开大屏，并提供一个轻量控制窗口显示局域网地址。
使用 PyInstaller 打包为单文件 Windows 可执行程序。
"""

from __future__ import annotations

import json
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path


def app_data_dir() -> Path:
    configured = os.environ.get("LOTTERY_DATA_DIR")
    if configured:
        return Path(configured)
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA") or str(Path.home())
        return Path(base) / "FreeLottery" / "data"
    return Path.home() / ".local" / "share" / "free-lottery" / "data"


def ensure_log_stream(data_dir: Path) -> None:
    if sys.stdout is not None and sys.stderr is not None:
        return
    log_dir = data_dir / "logs"
    try:
        log_dir.mkdir(parents=True, exist_ok=True)
        stream = open(log_dir / "app.log", "a", encoding="utf-8", buffering=1)
    except Exception:
        stream = open(os.devnull, "w", encoding="utf-8")
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


def existing_instance(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=0.7) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return bool(data.get("ok"))
    except Exception:
        return False


def port_free(port: int) -> bool:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind(("0.0.0.0", port))
        return True
    except OSError:
        return False
    finally:
        try:
            sock.close()
        except Exception:
            pass


def configured_port() -> int | None:
    raw = os.environ.get("LOTTERY_PORT", "").strip()
    if not raw:
        return None
    try:
        port = int(raw)
    except ValueError:
        return None
    return port if 1 <= port <= 65535 else None


def pick_port() -> tuple[int, bool]:
    """Return (port, already_running)."""
    preferred = configured_port()
    if preferred is not None:
        if existing_instance(preferred):
            return preferred, True
        if port_free(preferred):
            return preferred, False
    for port in range(8788, 8808):
        if existing_instance(port):
            return port, True
        if port_free(port):
            return port, False
    if preferred is not None and existing_instance(preferred):
        return preferred, True
    raise RuntimeError("没有可用端口")


def open_hotspot_settings() -> None:
    """打开 Windows 手机热点设置，手机连接该热点后可绕过校园网设备隔离。"""
    try:
        if os.name == "nt":
            os.startfile("ms-settings:network-mobilehotspot")  # type: ignore[attr-defined]
        else:
            webbrowser.open("ms-settings:network-mobilehotspot")
    except Exception:
        try:
            webbrowser.open("ms-settings:network-mobilehotspot")
        except Exception:
            pass


def open_browser(url: str, delay: float = 0.0) -> None:
    def run():
        if delay:
            time.sleep(delay)
        try:
            webbrowser.open(url)
        except Exception:
            pass

    if delay:
        threading.Thread(target=run, daemon=True).start()
    else:
        run()


def run_window(server_module, httpd, port: int) -> None:
    try:
        import tkinter as tk
        root = tk.Tk()
    except Exception:
        # 无图形界面时保持服务运行，直到进程被终止。
        try:
            while True:
                time.sleep(1.0)
        except KeyboardInterrupt:
            pass
        finally:
            try:
                httpd.shutdown()
                httpd.server_close()
            except Exception:
                pass
        return

    root.title("Free lottery")
    root.configure(bg="#f5f5f7")
    width, height = 392, 372
    try:
        screen_w = root.winfo_screenwidth()
        screen_h = root.winfo_screenheight()
        x = max(0, (screen_w - width) // 2)
        y = max(0, (screen_h - height) // 2)
        root.geometry(f"{width}x{height}+{x}+{y}")
    except Exception:
        root.geometry(f"{width}x{height}")
    root.resizable(False, False)

    try:
        root.attributes("-alpha", 0.0)
    except Exception:
        pass

    bg = "#f5f5f7"
    ink = "#0b0c0f"
    muted = "#6e6e73"
    surface = "#ffffff"

    head = tk.Frame(root, bg=bg)
    head.pack(fill="x", padx=26, pady=(22, 14))
    tk.Label(head, text="Free lottery", bg=bg, fg=ink, font=("Segoe UI", 22, "bold")).pack(anchor="w")
    tk.Label(head, text="本地服务已启动", bg=bg, fg=muted, font=("Microsoft YaHei UI", 10)).pack(anchor="w", pady=(4, 0))

    card = tk.Frame(root, bg=surface, padx=16, pady=13)
    card.pack(fill="x", padx=26)

    wifi_var = tk.StringVar(value="检测中…")
    ip_var = tk.StringVar(value="检测中…")

    def info_row(parent, key: str, var: tk.StringVar, first: bool = False):
        row = tk.Frame(parent, bg=surface)
        row.pack(fill="x", pady=(0 if first else 8, 0))
        tk.Label(row, text=key, bg=surface, fg=muted, font=("Segoe UI", 9, "bold"), width=6, anchor="w").pack(side="left")
        tk.Label(row, textvariable=var, bg=surface, fg=ink, font=("Microsoft YaHei UI", 11, "bold"), anchor="w", justify="left").pack(side="left", fill="x", expand=True)

    info_row(card, "WIFI", wifi_var, first=True)
    info_row(card, "IP", ip_var)

    hint = tk.Label(
        root,
        text="校园网若无法扫码访问，请开启手机热点并用手机连接",
        bg=bg,
        fg=muted,
        font=("Microsoft YaHei UI", 9),
        wraplength=336,
        justify="left",
    )
    hint.pack(fill="x", padx=27, pady=(9, 0))

    actions = tk.Frame(root, bg=bg)
    actions.pack(fill="x", padx=26, pady=(16, 0))
    actions.columnconfigure(0, weight=1)
    actions.columnconfigure(1, weight=1)

    local_url = f"http://127.0.0.1:{port}/"

    def on_open():
        webbrowser.open(local_url)

    def on_quit():
        try:
            root.withdraw()
        except Exception:
            pass
        try:
            httpd.shutdown()
        except Exception:
            pass
        try:
            httpd.server_close()
        except Exception:
            pass
        try:
            root.destroy()
        except Exception:
            pass

    open_btn = tk.Button(
        actions, text="打开大屏", command=on_open, bg=ink, fg="#ffffff",
        activebackground="#2c2c2e", activeforeground="#ffffff",
        font=("Microsoft YaHei UI", 11, "bold"), relief="flat", bd=0,
        highlightthickness=0, cursor="hand2", padx=12, pady=10,
    )
    open_btn.grid(row=0, column=0, sticky="ew", padx=(0, 5))

    quit_btn = tk.Button(
        actions, text="退出", command=on_quit, bg="#e8e8ed", fg=ink,
        activebackground="#dcdce1", activeforeground=ink,
        font=("Microsoft YaHei UI", 11), relief="flat", bd=0,
        highlightthickness=0, cursor="hand2", padx=12, pady=10,
    )
    quit_btn.grid(row=0, column=1, sticky="ew", padx=(5, 0))

    hotspot_btn = tk.Button(
        actions, text="手机热点设置", command=open_hotspot_settings, bg="#ffffff", fg=ink,
        activebackground="#e8e8ed", activeforeground=ink,
        font=("Microsoft YaHei UI", 10), relief="flat", bd=0,
        highlightthickness=0, cursor="hand2", padx=12, pady=9,
    )
    hotspot_btn.grid(row=1, column=0, columnspan=2, sticky="ew", pady=(8, 0))

    root.protocol("WM_DELETE_WINDOW", on_quit)

    stop_event = threading.Event()

    def refresh_network():
        try:
            snap = server_module.network_snapshot()
            wifi = str(snap.get("wifi") or "").strip() or "未连接"
            ip = str(snap.get("ip") or "127.0.0.1").strip()
            hotspot = bool(snap.get("hotspot")) or ip.startswith("192.168.137.")
            ip_text = f"{ip}:{port}" + (" · 热点" if hotspot else "")
        except Exception:
            wifi = "未连接"
            ip_text = f"127.0.0.1:{port}"

        def apply():
            if stop_event.is_set():
                return
            try:
                wifi_var.set(wifi)
                ip_var.set(ip_text)
            except Exception:
                pass

        try:
            root.after(0, apply)
        except Exception:
            pass

    def network_loop():
        while not stop_event.is_set():
            refresh_network()
            stop_event.wait(5.0)

    threading.Thread(target=network_loop, daemon=True).start()

    def on_closed():
        stop_event.set()

    root.bind("<Destroy>", lambda ev: on_closed() if ev.widget is root else None)
    try:
        root.attributes("-alpha", 1.0)
    except Exception:
        pass
    root.mainloop()
    stop_event.set()


def main() -> int:
    data_dir = app_data_dir()
    os.environ.setdefault("LOTTERY_DATA_DIR", str(data_dir))
    os.environ.setdefault("LOTTERY_HOST", "0.0.0.0")
    os.environ.setdefault("LOTTERY_LOCAL_APP", "1")
    ensure_log_stream(data_dir)

    try:
        port, running = pick_port()
    except Exception:
        return 1

    local_url = f"http://127.0.0.1:{port}/"
    if running:
        open_browser(local_url)
        return 0

    os.environ["LOTTERY_PORT"] = str(port)
    import server  # noqa: E402  (环境变量必须先设置)

    server.PORT = port
    server.HOST = "0.0.0.0"
    server.init_db()
    httpd = server.LotteryServer((server.HOST, server.PORT), server.LotteryHandler)
    threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.4}, daemon=True).start()
    open_browser(local_url, delay=0.35)
    run_window(server, httpd, port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
