"""Embed the renderer, GLB, and feature index in a double-clickable HTML file."""

import base64
import re
import sys
import zlib
from pathlib import Path


ROOT = Path(__file__).resolve().parent


def main():
    bundle = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "viewer.bundle.js"
    script = re.sub(r"</script", r"<\\/script", bundle.read_text(encoding="utf-8"), flags=re.I)
    license_text = (ROOT / "node_modules" / "three" / "LICENSE").read_text(encoding="utf-8")
    model = base64.b64encode((ROOT / "chennai-central.glb").read_bytes()).decode("ascii")
    info = (ROOT / "data" / "viewer.json").read_text(encoding="utf-8").replace("<", "\\u003c")
    downloads = []
    for identifier, name in (("dxf-bytes", "chennai-central.dxf"), ("geojson-bytes", "chennai-buildings.geojson")):
        encoded = base64.b64encode(zlib.compress((ROOT / name).read_bytes(), level=9)).decode("ascii")
        downloads.append(f'<script id="{identifier}" type="application/octet-stream">{encoded}</script>')
    template = (ROOT / "viewer.html").read_text(encoding="utf-8")
    template = template.replace("<!-- EMBEDDED_MODEL -->", (
        f'<script id="model-info" type="application/json">{info}</script>\n'
        f'<script id="model-bytes" type="application/octet-stream">{model}</script>\n'
        + "\n".join(downloads)
    )).replace("<!-- EMBEDDED_SCRIPT -->", f"<!-- Three.js licence\n{license_text}\n-->\n<script>{script}</script>")
    (ROOT / "index.html").write_text(template, encoding="utf-8")


if __name__ == "__main__":
    main()
