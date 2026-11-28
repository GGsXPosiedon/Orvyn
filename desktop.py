"""Windows adapter around VooDo's executor. Only validated tools are public."""
import base64
import ctypes
import hashlib
import importlib.util
import io
import json
import os
import platform
import re
import subprocess
import sys
import time
from pathlib import Path

from control_contract import INPUT, POINTER, validate_action

BLOCKED_APP = re.compile(r"powershell|\bpwsh\b|command prompt|\bcmd\b|terminal|regedit|registry editor|"
                         r"scripting|\bwscript\b|\bcscript\b|\bmshta\b|\brundll32\b", re.I)
BLOCKED_WINDOW = re.compile(r"orvyn|codex|powershell|command prompt|terminal|registry editor|task scheduler|"
                            r"user account control|windows security|credential|password manager", re.I)


def capability():
    missing = [name for name in ("pyautogui", "mss", "PIL", "pynput", "pygetwindow")
               if importlib.util.find_spec(name) is None]
    return {"version": 1, "ready": sys.platform == "win32" and not missing,
            "error": "Run Setup Orvyn Control.cmd, then restart the companion." if missing else
                     "Computer control requires Windows." if sys.platform != "win32" else ""}


class Desktop:
    def __init__(self):
        status = capability()
        if not status["ready"]:
            raise ValueError(status["error"])
        from voodo import computer
        self.computer = computer
        self.apps = {}
        self.target = None
        self.typed = ""
        ctypes.windll.user32.GetForegroundWindow.restype = ctypes.c_void_p
        ctypes.windll.user32.SetForegroundWindow.argtypes = [ctypes.c_void_p]
        ctypes.windll.user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
        ctypes.windll.user32.PostMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]

    @staticmethod
    def ps(script, env=None):
        # Scripts are fixed source strings. All data is passed in environment variables.
        result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
                                env={**os.environ, **(env or {})}, capture_output=True, text=True,
                                encoding="utf-8", errors="replace", timeout=15,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if result.returncode:
            raise ValueError("Windows could not complete this diagnostic or action.")
        output = result.stdout.strip().lstrip("\ufeff")
        try:
            return json.loads(output) if output else {}
        except ValueError:
            return {"text": output[:6000]}

    def inventory(self):
        apps = {}
        def add(name, kind, target):
            if not name or BLOCKED_APP.search(name + " " + target):
                return
            identity = hashlib.sha256((kind + ":" + target).encode()).hexdigest()[:20]
            apps[identity] = {"id": identity, "name": name[:160], "kind": kind, "target": target}
        for name, target in (("Notepad", "notepad.exe"), ("Calculator", "calc.exe"),
                             ("Paint", "mspaint.exe"), ("File Explorer", "explorer.exe"),
                             ("Task Manager", "taskmgr.exe")):
            add(name, "builtin", target)
        for name, target in (("Windows Settings", "ms-settings:"), ("Sound settings", "ms-settings:sound"),
                             ("Wi-Fi settings", "ms-settings:network-wifi"), ("Display settings", "ms-settings:display"),
                             ("Bluetooth settings", "ms-settings:bluetooth"), ("Printer settings", "ms-settings:printers"),
                             ("Storage settings", "ms-settings:storagesense")):
            add(name, "settings", target)
        try:
            result = self.ps("[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress")
            for item in result if isinstance(result, list) else [result]:
                target = item.get("AppID", "")
                if isinstance(target, str) and re.fullmatch(r"[\w.{}!\\/: -]{1,300}", target):
                    add(str(item.get("Name", "")), "registered", target)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            pass
        # Steam registers installed games in manifests, even without a Start shortcut.
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as key:
                steam = Path(winreg.QueryValueEx(key, "SteamPath")[0])
            libraries = [steam]
            index = steam / "steamapps" / "libraryfolders.vdf"
            if index.is_file() and index.stat().st_size < 1_000_000:
                libraries += [Path(path.replace("\\\\", "\\")) for path in
                              re.findall(r'"path"\s+"([^"]+)"', index.read_text(errors="replace"))]
            for library in libraries[:16]:
                if str(library).startswith("\\\\"):
                    continue
                for manifest in list((library / "steamapps").glob("appmanifest_*.acf"))[:500]:
                    if manifest.stat().st_size > 100000:
                        continue
                    data = manifest.read_text(errors="replace")
                    appid = re.search(r'"appid"\s+"(\d+)"', data)
                    title = re.search(r'"name"\s+"([^"]+)"', data)
                    if appid and title:
                        add(title[1], "steam", appid[1])
        except (OSError, ValueError):
            pass
        self.apps = apps
        return [{"id": item["id"], "name": item["name"]} for item in sorted(apps.values(), key=lambda x: x["name"])][:700]

    @staticmethod
    def windows():
        import pygetwindow as gw
        return [{"id": str(window._hWnd), "title": window.title[:200],
                 "rect": [window.left, window.top, window.width, window.height]} for window in gw.getAllWindows()
                if window.title and not BLOCKED_WINDOW.search(window.title)][:100]

    def activate(self, window_id):
        import pygetwindow as gw
        match = next((window for window in gw.getAllWindows() if str(window._hWnd) == str(window_id)
                      and window.title and not BLOCKED_WINDOW.search(window.title)), None)
        if match is None:
            raise ValueError("The target window is no longer available. Resume to observe the desktop again.")
        if match.isMinimized:
            match.restore()
        try:
            match.activate()
        except Exception:
            ctypes.windll.user32.ShowWindow(match._hWnd, 9)
            ctypes.windll.user32.SetForegroundWindow(match._hWnd)
        time.sleep(.3)
        if ctypes.windll.user32.GetForegroundWindow() != match._hWnd:
            raise ValueError("Windows refused to focus the target app. Focus it yourself, then resume.")
        return match

    def snapshot(self):
        from mss import mss
        from PIL import Image
        if self.target:
            try:
                self.activate(self.target)
            except ValueError:
                self.target = None
        foreground = ctypes.windll.user32.GetForegroundWindow()
        windows = self.windows()
        window = next((item for item in windows if item["id"] == str(foreground)), None)
        width, height = self.computer._pyautogui().size()
        with mss() as capture:
            raw = capture.grab({"left": 0, "top": 0, "width": width, "height": height})
            image = Image.frombytes("RGB", raw.size, raw.rgb)
        image.thumbnail((1600, 1200))
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=72)
        return {"image": "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode(),
                "width": width, "height": height, "window": window, "windows": windows,
                "captured_at": time.time()}

    def execute(self, action, observation):
        action = validate_action(action, self.typed)
        name, args = action["name"], action["args"]
        pg = self.computer._pyautogui()
        pg.failSafeCheck()
        if name in INPUT:
            window = observation.get("window")
            if not window or time.time() - observation["captured_at"] > 120:
                raise ValueError("The screen or target window is stale. Resume to observe it again.")
            target = self.activate(window["id"])
            if target.title[:200] != window["title"] or (window.get("rect") and
                    [target.left, target.top, target.width, target.height] != window["rect"]):
                raise ValueError("The target window changed. Resume for a fresh observation.")
            self.target = window["id"]
            if tuple(pg.size()) != (observation["width"], observation["height"]):
                raise ValueError("The display changed. Resume to observe it again.")
        if name in {"click", "double_click", "right_click"}:
            x = min(observation["width"] - 1, round(args["x"] * observation["width"] / 1000))
            y = min(observation["height"] - 1, round(args["y"] * observation["height"] / 1000))
            return getattr(self.computer, name)(x, y)
        if name == "open_app":
            item = self.apps.get(args["app_id"])
            if item is None:
                raise ValueError("That app was not found in this computer's app inventory.")
            if item["kind"] == "builtin":
                os.startfile(str(Path(os.environ.get("WINDIR", r"C:\Windows")) / "System32" / item["target"]))
            elif item["kind"] == "settings":
                os.startfile(item["target"])
            elif item["kind"] == "steam":
                os.startfile("steam://rungameid/" + item["target"])
            else:
                subprocess.Popen([str(Path(os.environ.get("WINDIR", r"C:\Windows")) / "explorer.exe"),
                                  "shell:AppsFolder\\" + item["target"]], shell=False)
            time.sleep(1.2)
            self.target = str(ctypes.windll.user32.GetForegroundWindow())
            return {"status": "launch requested", "app": item["name"]}
        if name in {"focus_window", "close_window"}:
            match = self.activate(args["window_id"])
            self.target = args["window_id"]
            if name == "close_window":
                ctypes.windll.user32.PostMessageW(match._hWnd, 0x0010, 0, 0)
                self.target = None
            return {"status": "close requested" if name == "close_window" else "focused", "window": match.title}
        if name == "type":
            if len(self.typed) + len(args["text"]) > 2000:
                raise ValueError("The run's typing limit was reached. Start a new task.")
            self.typed += args["text"]
            return self.computer.type(args["text"])
        if name in {"key", "hotkey", "scroll", "wait"}:
            return getattr(self.computer, name)(**args)
        if name == "get_system_info":
            class Memory(ctypes.Structure):
                _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong),
                            ("total_physical", ctypes.c_ulonglong), ("available_physical", ctypes.c_ulonglong),
                            ("total_page", ctypes.c_ulonglong), ("available_page", ctypes.c_ulonglong),
                            ("total_virtual", ctypes.c_ulonglong), ("available_virtual", ctypes.c_ulonglong),
                            ("available_extended", ctypes.c_ulonglong)]
            memory = Memory()
            memory.length = ctypes.sizeof(Memory)
            if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(memory)):
                raise ValueError("Windows could not report memory usage.")
            return {"os": platform.platform(), "cpu": platform.processor(), "logical_processors": os.cpu_count(),
                    "memory_total_bytes": memory.total_physical, "memory_available_bytes": memory.available_physical}
        scripts = {
            "get_event_log_errors": "@(Get-WinEvent -FilterHashtable @{LogName='Application';Level=2} -MaxEvents 8 -ErrorAction SilentlyContinue | Select-Object TimeCreated,Id,ProviderName,@{n='Message';e={$_.Message.Substring(0,[Math]::Min(1500,$_.Message.Length))}}) | ConvertTo-Json -Compress",
            "check_network_status": "Get-NetAdapter | Select-Object Name,Status,LinkSpeed | ConvertTo-Json -Compress",
            "get_ip_info": "Get-NetIPConfiguration | Select-Object InterfaceAlias,IPv4Address,IPv4DefaultGateway | ConvertTo-Json -Depth 3 -Compress",
            "list_printers": "Get-Printer | Select-Object Name,PrinterStatus,JobCount | ConvertTo-Json -Compress",
            "check_disk_space": "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,Size,FreeSpace | ConvertTo-Json -Compress",
            "list_startup_programs": "Get-CimInstance Win32_StartupCommand | Select-Object Name,Location | ConvertTo-Json -Compress",
            "flush_dns": "Clear-DnsClientCache; @{status='DNS cache cleared'} | ConvertTo-Json -Compress",
            "change_display_brightness": "Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Brightness=[byte]$env:ORVYN_LEVEL;Timeout=1} | Select-Object ReturnValue | ConvertTo-Json -Compress",
        }
        if name == "set_volume":
            return self.ps("$shell=New-Object -ComObject WScript.Shell; "
                           "for($i=0;$i -lt 50;$i++){$shell.SendKeys([char]174)}; "
                           "for($i=0;$i -lt ([int]$env:ORVYN_LEVEL/2);$i++){$shell.SendKeys([char]175)}; "
                           "@{status='Volume adjustment requested';level=[int]$env:ORVYN_LEVEL} | ConvertTo-Json -Compress",
                           {"ORVYN_LEVEL": str(args["level"])})
        if name in scripts:
            return self.ps("[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); " + scripts[name],
                           {"ORVYN_LEVEL": str(args.get("level", 0))})
        raise ValueError("Unsupported computer action.")
