"""Generate crisp multi-resolution Color Picker icons for the ChemDraw Add-ins toolbar."""

import colorsys
import math
from pathlib import Path
from PIL import Image, ImageDraw


def render_icon(size: int) -> Image.Image:
    # Render at 4x supersampling for crisp antialiasing
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    px = img.load()

    cx = (s - 1) / 2.0
    cy = (s - 1) / 2.0
    outer_r = s * 0.45
    inner_r = s * 0.21
    aa = 1.5

    for y in range(s):
        for x in range(s):
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)
            if dist <= outer_r + aa and dist >= inner_r - aa:
                angle = (math.atan2(dy, dx) + math.pi) / (2.0 * math.pi)
                r_f, g_f, b_f = colorsys.hsv_to_rgb(angle, 0.88, 0.96)

                # Smooth alpha edges
                a_out = max(0.0, min(1.0, (outer_r + aa - dist) / (2.0 * aa)))
                a_in = max(0.0, min(1.0, (dist - (inner_r - aa)) / (2.0 * aa)))
                alpha = int(round(255 * min(a_out, a_in)))
                if alpha > 0:
                    px[x, y] = (
                        int(round(r_f * 255)),
                        int(round(g_f * 255)),
                        int(round(b_f * 255)),
                        alpha,
                    )

    # Subtle crisp white center circle with dark ring
    draw = ImageDraw.Draw(img)
    ring_r = inner_r + s * 0.015
    draw.ellipse(
        [cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r],
        fill=(255, 255, 255, 245),
        outline=(30, 41, 59, 220),
        width=max(2, int(s * 0.02)),
    )

    # Eyedropper silhouette tilted at 45 deg across center-right
    # Tip pointing bottom-left, bulb top-right
    tip = (cx - s * 0.14, cy + s * 0.14)
    neck = (cx + s * 0.04, cy - s * 0.04)
    bulb = (cx + s * 0.15, cy - s * 0.15)
    body_w = max(3, int(s * 0.085))
    draw.line([tip, neck], fill=(17, 24, 39, 255), width=body_w)
    # Inner bright highlight on pipette body
    draw.line(
        [(tip[0] + s * 0.03, tip[1] - s * 0.03), (neck[0] - s * 0.01, neck[1] + s * 0.01)],
        fill=(102, 153, 204, 255),
        width=max(2, int(s * 0.035)),
    )
    # Collar
    collar_half = s * 0.065
    draw.line(
        [(neck[0] - collar_half, neck[1] - collar_half), (neck[0] + collar_half, neck[1] + collar_half)],
        fill=(17, 24, 39, 255),
        width=max(2, int(s * 0.04)),
    )
    # Bulb
    bulb_r = s * 0.075
    draw.ellipse(
        [bulb[0] - bulb_r, bulb[1] - bulb_r, bulb[0] + bulb_r, bulb[1] + bulb_r],
        fill=(17, 24, 39, 255),
    )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    out_dir = Path(__file__).resolve().parent.parent / "addin" / "icons"
    out_dir.mkdir(parents=True, exist_ok=True)
    for sz in (24, 32, 48, 64):
        icon = render_icon(sz)
        dest = out_dir / f"icon{sz}.png"
        icon.save(dest, "PNG")
        print(f"Saved {dest} ({sz}x{sz})")


if __name__ == "__main__":
    main()
