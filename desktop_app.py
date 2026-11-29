"""Orvyn Windows desktop entry point; starts and owns its loopback runtime."""
import argparse
import ctypes
import json
import os
from pathlib import Path
import sys
import threading

from orvyn import SupportServer
from windows_input import configure_dpi

APP_VERSION = "0.3.0"


class DesktopRuntime:
    def __init__(self, port=18765):
        try:
            self.server = SupportServer(port, enable_windows=True, desktop=True)
        except OSError:
            if port == 0:
                raise
            self.server = SupportServer(0, enable_windows=True, desktop=True)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.closed = False

    def start(self):
        self.thread.start()
        return self.server.origin

    def close(self):
        if self.closed:
            return
        self.closed = True
        runner = self.server.control
        if runner.data["id"]:
            runner.command(runner.data["id"], "stop")
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)


def single_instance():
    kernel = ctypes.windll.kernel32
    kernel.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
    kernel.CreateMutexW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel.CreateMutexW(None, False, "Local\\Orvyn.Desktop.02")
    if not handle:
        raise OSError("Could not create application instance")
    if kernel.GetLastError() == 183:
        user = ctypes.windll.user32
        user.FindWindowW.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p]
        user.FindWindowW.restype = ctypes.c_void_p
        user.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
        user.SetForegroundWindow.argtypes = [ctypes.c_void_p]
        window = user.FindWindowW(None, "Orvyn")
        if window:
            user.ShowWindow(window, 9)
            user.SetForegroundWindow(window)
        kernel.CloseHandle(handle)
        return None
    return handle


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--smoke-report", type=Path, help="Validate the bundled runtime without observing or controlling the PC.")
    parser.add_argument("--data-dir", type=Path, help="Override the WebView storage directory for development.")
    args = parser.parse_args()
    if sys.platform != "win32":
        raise RuntimeError("Orvyn Desktop requires Windows 10 or newer.")
    configure_dpi()
    if args.smoke_report:
        from urllib.request import ProxyHandler, build_opener
        with_status = DesktopRuntime(port=0)
        try:
            origin = with_status.start()
            client = build_opener(ProxyHandler({}))
            with client.open(origin + "/api/config", timeout=15) as response:
                config = json.load(response)
            with client.open(origin, timeout=5) as response:
                html = response.read().decode()
            report = {"version": APP_VERSION, "desktop": config["desktop"],
                      "windows": config["windows"], "control": config["control"],
                      "chat": config["chat"], "provider": config["provider"],
                      "frontend": "/assets/index-" in html, "frozen": bool(getattr(sys, "frozen", False))}
            args.smoke_report.write_text(json.dumps(report, indent=2), encoding="utf-8")
        finally:
            with_status.close()
        return
    mutex = single_instance()
    if mutex is None:
        return
    runtime = None
    try:
        import webview
        storage = args.data_dir or Path(os.environ["LOCALAPPDATA"]) / "Orvyn" / "WebView"
        storage.mkdir(parents=True, exist_ok=True)
        runtime = DesktopRuntime()
        origin = runtime.start()
        # No Python API is exposed to page JavaScript. The same token-checked HTTP
        # routes as the companion preserve the per-task consent/approval boundary.
        window = webview.create_window("Orvyn", origin, width=1280, height=900,
                                       min_size=(760, 600), background_color="#ece6dd",
                                       text_select=True)
        window.events.closed += runtime.close
        webview.start(gui="edgechromium", private_mode=False, storage_path=str(storage))
    except Exception:
        ctypes.windll.user32.MessageBoxW(None,
            "Orvyn could not open. Close it and try again. Windows 10/11 and the Microsoft Edge WebView2 Runtime are required.",
            "Orvyn", 0x10)
        raise
    finally:
        if runtime:
            runtime.close()
        ctypes.windll.kernel32.CloseHandle(mutex)


if __name__ == "__main__":
    main()
