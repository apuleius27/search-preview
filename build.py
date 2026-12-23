"""Build Search Preview Pane or verify the packaged XPI against this checkout."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
MANIFEST = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))
XPI = ROOT / f"search-preview-pane-{MANIFEST['version']}.xpi"

# Fixed metadata and uncompressed entries give identical bytes across platforms.
FILES = ("icon.svg", "manifest.json", "preview.js", "schema.json", "start.js")


def build():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name in FILES:
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, (SRC / name).read_bytes())
    return buffer.getvalue()


def check():
    checksum, name = (ROOT / "SHA256SUMS").read_text().split()
    if name != XPI.name or hashlib.sha256(XPI.read_bytes()).hexdigest() != checksum:
        raise ValueError("The XPI does not match SHA256SUMS")
    with zipfile.ZipFile(XPI) as archive:
        if sorted(archive.namelist()) != sorted(FILES):
            raise ValueError("Unexpected XPI contents")
        for name in FILES:
            if archive.read(name) != (SRC / name).read_bytes():
                raise ValueError(f"Source mismatch in {name}")
    print(f"Verified {XPI.name} and all {len(FILES)} source files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check the XPI without writing it")
    if parser.parse_args().check:
        check()
    else:
        data = build()
        XPI.write_bytes(data)
        print(hashlib.sha256(data).hexdigest(), XPI.name, sep="  ")
