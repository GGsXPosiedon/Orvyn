"""Wire format and validation for the actions shown in Orvyn's approval UI."""

import re
import unicodedata


TOOLS = {
    "open_app": {"app_id": "An identifier from the installed-app list"},
    "focus_window": {"window_id": "An identifier from the observed windows"},
    "close_window": {"window_id": "An identifier from the observed windows"},
    "click": {"x": "Screen X (0–1000)", "y": "Screen Y (0–1000)"},
    "double_click": {"x": "Screen X (0–1000)", "y": "Screen Y (0–1000)"},
    "right_click": {"x": "Screen X (0–1000)", "y": "Screen Y (0–1000)"},
    "type": {"text": "Ordinary single-line text, up to 500 characters"},
    "key": {"key": "One of the listed key names"},
    "hotkey": {"keys": "An ordered list from the listed key combinations"},
    "scroll": {"amount": "Whole wheel steps from -8 (down) to 8 (up)"},
    "wait": {"seconds": "A duration from 0.2 to 3 seconds"},
    "get_system_info": {},
    "get_event_log_errors": {},
    "check_network_status": {},
    "get_ip_info": {},
    "list_printers": {},
    "check_disk_space": {},
    "list_startup_programs": {},
    "set_volume": {"level": "Whole percent from 0 to 100"},
    "change_display_brightness": {"level": "Whole percent from 0 to 100"},
    "flush_dns": {},
}

READ_ONLY = frozenset({
    "wait", "get_system_info", "get_event_log_errors", "check_network_status", "get_ip_info",
    "list_printers", "check_disk_space", "list_startup_programs",
})
POINTER = frozenset({"click", "double_click", "right_click", "scroll"})
INPUT = POINTER | {"type", "key", "hotkey"}
KEYS = frozenset({
    "enter", "tab", "esc", "backspace", "space", "left", "right", "up", "down",
    "home", "end", "pageup", "pagedown", "f5",
})
HOTKEYS = frozenset({("ctrl", key) for key in ("a", "c", "f", "s")}) | {
    ("alt", "tab"), ("win", "i"), ("win", "d"),
}

IDENTIFIER = re.compile(r"[A-Za-z0-9_-]{1,100}")
NUMERIC_FIELDS = {"x": (0, 1000), "y": (0, 1000), "amount": (-8, 8), "level": (0, 100)}
COMMAND_WORDS = re.compile(
    r"\b(?:powershell|pwsh|cmd(?:\.exe)?|wscript|cscript|mshta|rundll32|regedit|"
    r"schtasks|certutil|bitsadmin|msiexec|diskpart|bcdedit|dism|netsh|iex|"
    r"invoke-expression|invoke-webrequest|start-process|set-executionpolicy|"
    r"remove-item|new-item|set-itemproperty|start-bitstransfer|downloadstring)\b"
    r"|\b(?:reg|net|sc|curl|wget|winget|choco|scoop|python|bash|wsl|ssh)\s+[-/\w]"
    r"|(?:-encodedcommand\b|\$\(|`|\|\||&&|\|\s*(?:out-|select-|where-))"
)


def _text_is_allowed(text, typed):
    if not isinstance(text, str) or not 1 <= len(text) <= 500:
        return False
    if len(typed) + len(text) > 2000 or any(unicodedata.category(char) in {"Cc", "Cs"} for char in text):
        return False
    joined = unicodedata.normalize("NFKC", typed + text).casefold()
    visible = "".join(char for char in joined if unicodedata.category(char) != "Cf")
    return COMMAND_WORDS.search(visible) is None


def _valid_field(field, value, typed):
    if field in NUMERIC_FIELDS:
        lower, upper = NUMERIC_FIELDS[field]
        return type(value) is int and lower <= value <= upper
    if field in {"app_id", "window_id"}:
        return isinstance(value, str) and IDENTIFIER.fullmatch(value) is not None
    if field == "key":
        return isinstance(value, str) and value in KEYS
    if field == "keys":
        return (isinstance(value, list) and all(isinstance(key, str) for key in value)
                and tuple(value) in HOTKEYS)
    if field == "seconds":
        return type(value) in {int, float} and 0.2 <= value <= 3
    return field == "text" and _text_is_allowed(value, typed)


def validate_action(action, typed=""):
    if not isinstance(action, dict) or action.keys() != {"name", "args"}:
        raise ValueError("An action must contain a tool name and its arguments.")
    name, args = action["name"], action["args"]
    if not isinstance(name, str) or name not in TOOLS:
        raise ValueError("That action is unavailable on this PC.")
    if not isinstance(args, dict) or args.keys() != TOOLS[name].keys():
        raise ValueError("The action had unexpected or missing arguments.")
    for field, value in args.items():
        if not _valid_field(field, value, typed):
            if field == "text":
                raise ValueError("Orvyn can enter ordinary text within the task's typing limits.")
            raise ValueError(f"The action had an invalid {field} value.")
    return {"name": name, "args": dict(args)}


def action_title(action, apps=(), windows=()):
    name, args = action["name"], action["args"]
    if name == "open_app":
        target = next((app["name"] for app in apps if app["id"] == args["app_id"]), "selected app")
        return "Open " + target
    if name in {"focus_window", "close_window"}:
        target = next((item["title"] for item in windows if item["id"] == args["window_id"]), "selected window")
        return ("Focus " if name == "focus_window" else "Close ") + target
    label = name.replace("_", " ").capitalize()
    if name in POINTER and name != "scroll":
        return f"{label} at ({args['x']}, {args['y']})"
    if name == "type":
        return "Enter text in the active field"
    return label
