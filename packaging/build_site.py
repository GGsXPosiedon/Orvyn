"""Build the browser assets, hosted project, and Windows companion download."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"
HOSTED = ROOT / "hosted"
SHARED = ("llm.py", "speech.py", "control_contract.py", "control_planner.py", "playbooks.json")
COMPANION = (
    *SHARED, "orvyn.py", "control_runner.py", "desktop.py", "windows_input.py",
    "control-requirements.txt", "Connect Orvyn.cmd", "Launch Orvyn.cmd", "Setup Orvyn Control.cmd",
    "FRONTEND-NOTICES.txt", "NOTICE-ORVYN.txt", "README.md",
)
HASHED_ASSET = re.compile(r".+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+")


def write_demo_catalog():
    catalog = json.loads((ROOT / "playbooks.json").read_text(encoding="utf-8"))
    for item in catalog:
        del item["uri"]
    (FRONTEND / "src/lib/playbooks.json").write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
    )


def build_assets(output, hosted):
    npm = "npm.cmd" if os.name == "nt" else "npm"
    env = {**os.environ, "VITE_ORVYN_DEMO": "1" if hosted else "0"}
    subprocess.run([npm, "run", "build", "--", "--outDir", str(output)], cwd=FRONTEND, env=env, check=True)


def write_companion(local, destination):
    with ZipFile(destination, "w", ZIP_DEFLATED) as package:
        for name in COMPANION:
            package.write(ROOT / name, f"Orvyn/{name}")
        for path in sorted(local.rglob("*")):
            if path.is_file():
                package.write(path, "Orvyn/static/" + path.relative_to(local).as_posix())


def replace_generated_files(source, destination):
    if not destination.resolve().is_relative_to(ROOT):
        raise ValueError(f"Generated files must stay inside {ROOT}")
    shutil.copytree(source, destination, dirs_exist_ok=True)
    for path in (destination / "assets").glob("*"):
        if path.is_file() and HASHED_ASSET.fullmatch(path.name) and not (source / "assets" / path.name).is_file():
            path.unlink()


def publish_web(local, online):
    write_companion(local, online / "Orvyn-companion.zip")
    for name in ("FRONTEND-NOTICES.txt", "NOTICE-ORVYN.txt"):
        shutil.copy2(ROOT / name, online / name)
    for name in SHARED:
        shutil.copy2(ROOT / name, HOSTED / name)
    for path in (ROOT / "api").glob("*.py"):
        shutil.copy2(path, HOSTED / "api" / path.name)
    replace_generated_files(local, ROOT / "static")
    replace_generated_files(online, HOSTED / "public")


def build():
    write_demo_catalog()
    build_dir = (ROOT / "build").resolve()
    if build_dir.parent != ROOT:
        raise ValueError("The web build directory must be inside the Orvyn project.")
    scratch = build_dir / f"web-{uuid4().hex}"
    scratch.mkdir(parents=True)
    try:
        local, online = scratch / "local", scratch / "hosted"
        build_assets(local, hosted=False)
        build_assets(online, hosted=True)
        publish_web(local, online)
    finally:
        shutil.rmtree(scratch)


if __name__ == "__main__":
    build()
