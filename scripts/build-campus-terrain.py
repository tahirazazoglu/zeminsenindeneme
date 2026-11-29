"""Package the four z13 Mapzen Terrarium tiles around Çiftlikköy into local data."""

from base64 import b64encode
from io import BytesIO
import json
from pathlib import Path
import sys

from PIL import Image

zoom = 13
tile_keys = [(4881, 3194), (4881, 3195), (4882, 3194), (4882, 3195)]
if len(sys.argv) != 2:
    raise SystemExit("Usage: python3 scripts/build-campus-terrain.py /path/to/terrain-tiles")
directory = Path(sys.argv[1])
tiles = {}

for x, y in tile_keys:
    with Image.open(directory / f"{x}-{y}.png") as source:
        if source.size != (256, 256):
            raise ValueError(f"Unexpected DEM tile size for {x}/{y}")
        # Terrarium's blue channel holds fractional metres. The integer channels
        # preserve relief at this scale and keep the bundled terrain compact.
        red, green, _ = source.convert("RGB").split()
    encoded = BytesIO()
    Image.merge("RGB", (red, green, Image.new("L", (256, 256)))).save(
        encoded, format="PNG", optimize=True
    )
    tiles[f"{zoom}/{x}/{y}"] = b64encode(encoded.getvalue()).decode("ascii")

output = Path(__file__).resolve().parent.parent / "apps/mobile/campus/terrain-data.json"
output.write_text(json.dumps(tiles, separators=(",", ":")) + "\n", encoding="utf-8")
