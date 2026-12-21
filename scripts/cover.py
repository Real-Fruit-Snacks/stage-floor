"""Build the README and social artwork with the adjacent RFS cover renderer."""
import importlib.util
import os
from pathlib import Path
import tempfile
import tomllib

REPO = Path(__file__).resolve().parents[1]
BRAND = Path(os.environ.get("RFS_BRAND_DIR", REPO.parent / "rfs-brand"))
ASSETS = REPO / "docs" / "assets"

# Arrive at the still frame once, moving in the direction the geese face.
FLIGHT = """<style>
@media (prefers-reduced-motion:no-preference) {
  .birds { animation: flight 3.2s ease-out both }
  @keyframes flight { from { transform:translate(52px,8px) } }
}
</style>"""


def main():
    source = BRAND / "tools" / "make-cover.py"
    if not source.is_file():
        raise SystemExit("[x] Set RFS_BRAND_DIR to a checkout of Real-Fruit-Snacks/rfs-brand.")
    spec = importlib.util.spec_from_file_location("rfs_cover", source)
    cover = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cover)
    cfg = tomllib.loads((ASSETS / "cover.toml").read_text(encoding="utf-8"))

    cover.TRACK_DISPLAY = 0.055
    scene = (ASSETS / "operator.svg").read_text(encoding="utf-8")
    foreground = scene.split("</title>", 1)[1].rsplit("</svg>", 1)[0]
    with tempfile.TemporaryDirectory() as directory:
        for mode, suffix in (("dark", ""), ("light", "-light")):
            landscape = BRAND / "docs" / "assets" / f"cover-art{suffix}.svg"
            panel = Path(directory) / f"landscape-{mode}.svg"
            # Set the sun between the title and headset on the 528-unit panel.
            sky = landscape.read_text(encoding="utf-8").strip()
            panel.write_text(f'{FLIGHT}\n<g transform="translate(-82 0)">{sky}</g>\n{foreground}',
                             encoding="utf-8", newline="\n")
            output = ASSETS / f"cover-{mode}.svg"
            svg = cover.compose(cfg, mode, directory)
            clean = "\n".join(line.rstrip() for line in svg.splitlines()) + "\n"
            output.write_text(clean, encoding="utf-8", newline="\n")
            print(f"[ok] Wrote {output.name}")
            cover.render_png(clean, str(output.with_suffix(".png")), width=1200)
            print(f"[ok] Wrote {output.stem}.png")
        cover.render_png(cover.compose(cfg, "dark", directory, social=True), str(ASSETS / "social-dark.png"))
        print("[ok] Wrote social-dark.png")


if __name__ == "__main__":
    main()
