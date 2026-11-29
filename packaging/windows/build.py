"""Build Orvyn's Windows x64 installer and portable archive."""

import importlib.metadata
import os
from pathlib import Path
import shutil
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

from PIL import Image, ImageDraw
import PyInstaller.__main__


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "build" / "windows"
APP = OUTPUT / "Orvyn"
NOTICES = ("FRONTEND-NOTICES.txt", "NOTICE-ORVYN.txt")


def make_icon(path):
    image = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((8, 8, 248, 248), radius=56, fill="#ece6dd")
    draw.arc((50, 45, 198, 211), 40, 305, fill="#006653", width=13)
    draw.arc((80, 76, 174, 180), 220, 485, fill="#006653", width=13)
    draw.ellipse((115, 114, 141, 140), fill="#006653")
    draw.ellipse((171, 51, 193, 73), fill="#006653")
    draw.ellipse((56, 183, 78, 205), fill="#006653")
    image.save(path, sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


def write_notices():
    import sys

    notices = ["Orvyn Desktop includes the following third-party packages and notices.\n"]
    for distribution in sorted(importlib.metadata.distributions(), key=lambda item: item.metadata["Name"].lower()):
        notices.append(f"\n{'=' * 72}\n{distribution.metadata['Name']} {distribution.version}\n")
        licenses = [file for file in distribution.files or [] if "license" in file.name.lower()
                    and ".dist-info/" in file.as_posix()]
        for license_file in licenses:
            path = Path(distribution.locate_file(license_file))
            if path.is_file() and path.stat().st_size < 200000:
                notices.append(path.read_text(encoding="utf-8", errors="replace") + "\n")
        if not licenses:
            notices.append(distribution.metadata.get("License") or
                           distribution.metadata.get("License-Expression", "See upstream project license"))
            notices.extend("\n" + url for url in distribution.metadata.get_all("Project-URL", []))

    python_license = Path(sys.base_prefix) / "LICENSE.txt"
    if python_license.is_file():
        notices.extend(["\nPython runtime\n", python_license.read_text(encoding="utf-8")])
    (APP / "THIRD-PARTY-DESKTOP.txt").write_text("".join(notices), encoding="utf-8")


def build():
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    if not compiler.is_file():
        raise SystemExit("Install the .NET Framework C# compiler to build Orvyn Setup.")

    OUTPUT.mkdir(parents=True, exist_ok=True)
    icon = OUTPUT / "orvyn.ico"
    make_icon(icon)
    options = [
        str(ROOT / "desktop_app.py"), "--name=Orvyn", "--onedir", "--windowed", "--noconfirm",
        f"--distpath={OUTPUT}", f"--workpath={OUTPUT / 'pyinstaller'}", f"--specpath={OUTPUT}",
        f"--paths={ROOT}", f"--icon={icon}", "--collect-all=webview", "--collect-all=pythonnet",
        "--collect-all=clr_loader", "--hidden-import=pyautogui", "--hidden-import=mss",
        "--hidden-import=PIL.Image", "--hidden-import=pynput", "--hidden-import=pygetwindow",
        "--hidden-import=desktop_cloud", "--exclude-module=pytest",
        "--exclude-module=tkinter", "--exclude-module=IPython", "--exclude-module=matplotlib",
        "--exclude-module=sitecustomize", "--exclude-module=usercustomize",
    ]
    for name in ("static", "playbooks.json", "desktop_voice.ps1", *NOTICES):
        source = ROOT / name
        target = name if source.is_dir() else "."
        options.extend(["--add-data", f"{source}{os.pathsep}{target}"])
    PyInstaller.__main__.run(options)

    for name in NOTICES:
        shutil.copy2(ROOT / name, APP / name)
    write_notices()
    portable = OUTPUT / "Orvyn-Portable.zip"
    with ZipFile(portable, "w", ZIP_DEFLATED) as package:
        for path in sorted(APP.rglob("*")):
            if path.is_file():
                package.write(path, path.relative_to(APP).as_posix())

    setup_source = Path(__file__).with_name("Setup.cs")
    uninstaller = OUTPUT / "Uninstall Orvyn.exe"
    installer = OUTPUT / "Orvyn-Setup.exe"
    csc = [
        str(compiler), "/nologo", "/target:winexe", "/platform:x64", "/optimize+", f"/win32icon:{icon}",
        "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll", "/reference:Microsoft.CSharp.dll",
        "/reference:System.IO.Compression.dll", "/reference:System.IO.Compression.FileSystem.dll",
    ]
    subprocess.run(csc + ["/define:UNINSTALLER", f"/out:{uninstaller}", str(setup_source)], check=True)
    subprocess.run(csc + [
        f"/out:{installer}", f"/resource:{portable},payload.zip", f"/resource:{uninstaller},Uninstall.exe",
        *(f"/resource:{ROOT / name},{name}" for name in NOTICES), str(setup_source),
    ], check=True)


if __name__ == "__main__":
    build()
