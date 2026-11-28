"""Validated tool boundary, adapted from VooDo's protocol and tool guards."""
import json
import re
import unicodedata

TOOLS = {
    "open_app": {"app_id": "ID from installed apps; never a path, command, or invented ID"},
    "focus_window": {"window_id": "ID from visible windows"},
    "close_window": {"window_id": "ID from visible windows; asks app to close without force killing"},
    "click": {"x": "integer 0..1000", "y": "integer 0..1000"},
    "double_click": {"x": "integer 0..1000", "y": "integer 0..1000"},
    "right_click": {"x": "integer 0..1000", "y": "integer 0..1000"},
    "type": {"text": "plain text, max 500 characters; never shell commands or credentials"},
    "key": {"key": "enter, tab, esc, backspace, space, arrows, home, end, pageup, pagedown, f5"},
    "hotkey": {"keys": "array: ctrl+a/c/f/s, alt+tab, or win+i/d; other combinations refused"},
    "scroll": {"amount": "integer -8..8; positive is up"},
    "wait": {"seconds": "number 0.2..3"},
    "get_system_info": {}, "get_event_log_errors": {}, "check_network_status": {},
    "get_ip_info": {}, "list_printers": {}, "check_disk_space": {}, "list_startup_programs": {},
    "set_volume": {"level": "integer 0..100"},
    "change_display_brightness": {"level": "integer 0..100"},
    "flush_dns": {},
}
READ_ONLY = {"get_system_info", "get_event_log_errors", "check_network_status", "get_ip_info",
             "list_printers", "check_disk_space", "list_startup_programs", "wait"}
POINTER = {"click", "double_click", "right_click", "scroll"}
INPUT = POINTER | {"type", "key", "hotkey"}
KEYS = {"enter", "tab", "esc", "backspace", "space", "left", "right", "up", "down",
        "home", "end", "pageup", "pagedown", "f5"}
HOTKEYS = {("ctrl", "a"), ("ctrl", "c"), ("ctrl", "f"), ("ctrl", "s"),
           ("alt", "tab"), ("win", "i"), ("win", "d")}
# From VooDo's rolling-keystroke guard. Normalization catches split / invisible tokens.
DANGEROUS_TEXT = re.compile(
    r"powershell|pwsh|cmd\.exe|cmd/[ck]|invoke-expression|frombase64string|-encodedcommand|"
    r"netuser|netlocalgroup|reg(add|delete)|rundll32|regsvr32|mshta|wscript|cscript|bitsadmin|"
    r"certutil|shutdown/|format[a-z]:|del/[sf]|rmdir/[sq]|curlhttp|wgethttp|invoke-webrequest|"
    r"start-process|schtasks|netsh|\.(bat|cmd|ps1|vbs|hta|scr|jse|wsf)\b")


def normalized(text):
    return "".join(ch for ch in unicodedata.normalize("NFKC", text).lower()
                   if not ch.isspace() and unicodedata.category(ch) != "Cf")


def validate_action(action, typed=""):
    if not isinstance(action, dict) or set(action) != {"name", "args"} or action["name"] not in TOOLS:
        raise ValueError("This computer action is not supported.")
    name, args = action["name"], action["args"]
    if isinstance(args, str):
        if len(args) > 2000:
            raise ValueError("The proposed action is too large.")
        args = json.loads(args)
    if not isinstance(args, dict) or set(args) != set(TOOLS[name]):
        raise ValueError("The proposed action has invalid arguments.")
    args = dict(args)
    for key in ("app_id", "window_id"):
        if key in args and (not isinstance(args[key], str) or not re.fullmatch(r"[A-Za-z0-9:_-]{1,100}", args[key])):
            raise ValueError("Select an app or window from the current computer inventory.")
    for key, low, high in (("x", 0, 1000), ("y", 0, 1000), ("amount", -8, 8), ("level", 0, 100)):
        if key in args and (type(args[key]) is not int or not low <= args[key] <= high):
            raise ValueError("The proposed action is outside the allowed range.")
    if name == "wait" and (type(args["seconds"]) not in (int, float) or not .2 <= args["seconds"] <= 3):
        raise ValueError("Wait between 0.2 and 3 seconds.")
    if name == "type":
        text = args["text"]
        if not isinstance(text, str) or not 1 <= len(text) <= 500 or any(ord(ch) < 32 for ch in text):
            raise ValueError("Type plain text in a single field, up to 500 characters.")
        if DANGEROUS_TEXT.search(normalized(typed + text)):
            raise ValueError("Command typing is blocked. Use a supported diagnostic tool.")
    if name == "key" and (not isinstance(args["key"], str) or args["key"] not in KEYS):
        raise ValueError("That key is not available for computer control.")
    if name == "hotkey" and (not isinstance(args["keys"], list) or not all(isinstance(key, str) for key in args["keys"])
                             or tuple(args["keys"]) not in HOTKEYS):
        raise ValueError("That key combination is not available for computer control.")
    return {"name": name, "args": args}


def action_title(action, apps=(), windows=()):
    name, args = action["name"], action["args"]
    if name == "open_app":
        label = next((item["name"] for item in apps if item["id"] == args["app_id"]), "selected app")
        return "Open " + label
    if name in {"focus_window", "close_window"}:
        label = next((item["title"] for item in windows if item["id"] == args["window_id"]), "selected window")
        return ("Focus " if name == "focus_window" else "Close ") + label[:100]
    if name == "type":
        return "Type into the selected field"
    if name in {"click", "double_click", "right_click"}:
        return name.replace("_", " ").capitalize() + f' at ({args["x"]}, {args["y"]})'
    return name.replace("_", " ").capitalize()
