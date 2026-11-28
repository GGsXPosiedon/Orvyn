"""Mouse and keyboard driver for actions already approved by Orvyn."""

import ctypes
import sys
import time


def configure_dpi():
    """Keep captured positions, window bounds, and clicks in physical pixels."""
    if sys.platform != "win32":
        return
    user = ctypes.windll.user32
    per_monitor = getattr(user, "SetProcessDpiAwarenessContext", None)
    if per_monitor is not None:
        per_monitor.argtypes = [ctypes.c_void_p]
        if per_monitor(ctypes.c_void_p(-4)):  # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
            return
    user.SetProcessDPIAware()


class WindowsInput:
    def __init__(self):
        configure_dpi()
        import pyautogui

        self.mouse = pyautogui

    def size(self):
        return tuple(self.mouse.size())

    def check_failsafe(self):
        self.mouse.failSafeCheck()

    def point(self, name, x, y):
        button = "right" if name == "right_click" else "left"
        count = 2 if name == "double_click" else 1
        self.mouse.click(x, y, clicks=count, interval=0.08, button=button)
        return {"status": "clicked", "x": x, "y": y, "button": button, "count": count}

    def type(self, text):
        from pynput.keyboard import Controller

        self.check_failsafe()
        try:
            Controller().type(text)
        except (ValueError, OSError, Controller.InvalidCharacterException) as exc:
            raise ValueError("Windows could not enter the text in the current app.") from exc
        return {"status": "typed", "characters": len(text)}

    def key(self, key):
        self.mouse.press(key)
        return {"status": "pressed", "key": key}

    def hotkey(self, keys):
        self.mouse.hotkey(*keys, interval=0.05)
        return {"status": "pressed", "keys": list(keys)}

    def scroll(self, amount):
        self.mouse.scroll(amount)
        return {"status": "scrolled", "amount": amount}

    @staticmethod
    def wait(seconds):
        time.sleep(seconds)
        return {"status": "waited", "seconds": seconds}
