"""Run an offline Search Messages test in a disposable profile."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TESTS = ROOT / "tests"


def install(profile):
    subprocess.run([sys.executable, ROOT / "build.py", "--check"], check=True)
    manifest = json.loads((ROOT / "src/manifest.json").read_text(encoding="utf-8"))
    package = ROOT / f"search-preview-pane-{manifest['version']}.xpi"
    extensions = profile / "extensions"
    extensions.mkdir()
    gecko = manifest["browser_specific_settings"]["gecko"]
    shutil.copyfile(package, extensions / (gecko["id"] + ".xpi"))
    shutil.copyfile(TESTS / "user.js", profile / "user.js")

    # A separate test extension supplies synthetic mail and drives the dialog.
    gecko["id"] = "search-preview-tests@local.invalid"
    manifest["name"] = "Search Preview Pane offline tests"
    manifest.pop("icons", None)
    with zipfile.ZipFile(extensions / (gecko["id"] + ".xpi"), "w") as driver:
        driver.writestr("manifest.json", json.dumps(manifest))
        driver.write(TESTS / "dialog.js", "preview.js")
        for name in ("schema.json", "start.js"):
            driver.write(ROOT / "src" / name, name)


def run(binary, profile, screenshot):
    install(profile)
    result = profile / "result.json"
    log = profile / "process.log"
    env = dict(os.environ, MOZ_NO_REMOTE="1", MOZ_ENABLE_WAYLAND="0")
    if sys.platform.startswith("linux"):
        env.update(HOME=str(profile), GDK_BACKEND="x11")
    cmd = [binary, "-no-remote", "-offline", "-profile", str(profile)]
    captured = False
    with log.open("wb") as stream, subprocess.Popen(
        cmd, stdout=stream, stderr=subprocess.STDOUT, env=env
    ) as process:
        try:
            deadline = time.monotonic() + 100
            while time.monotonic() < deadline and process.poll() is None:
                if screenshot and not captured and (profile / "ready").exists():
                    wid = subprocess.check_output(
                        ["xdotool", "search", "--onlyvisible", "--name", "^Search Messages$"],
                        text=True, timeout=5, env=env,
                    ).splitlines()[-1]
                    subprocess.run(["import", "-window", wid, screenshot],
                                   env=env, check=True, timeout=5)
                    captured = True
                if result.exists():
                    report = json.loads(result.read_text(encoding="utf-8"))
                    for name in report["passed"]:
                        print("PASS", name)
                    if report.get("error"):
                        print(log.read_text(encoding="utf-8", errors="replace")[-1400:])
                        raise RuntimeError(report["error"])
                    if not report["passed"] or (screenshot and not captured):
                        raise RuntimeError("The desktop test did not finish")
                    print(f"{len(report['passed'])} checks passed")
                    return
                time.sleep(0.1)
            print(log.read_text(encoding="utf-8", errors="replace")[-2000:])
            raise RuntimeError(f"No test report. Client exit code {process.poll()}")
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path, help="Path to the Betterbird or Thunderbird executable")
    parser.add_argument("--screenshot", type=Path, help="Capture the sample dialog on a private X display")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="search-preview-pane-") as directory:
        run(str(args.binary.resolve(strict=True)), Path(directory).resolve(), args.screenshot)
