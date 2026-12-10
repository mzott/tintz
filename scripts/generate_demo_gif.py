"""Generate a crisp LinkedIn-ready demo GIF for tintZ (ChemDraw Color Picker Add-in).

Dynamically parses a CDXML structure (defaulting to C:\\Users\\mdzot\\Desktop\\20-iso-veratramine.cdxml),
captures real screenshots of addin/main.html at each workflow state via headless Microsoft Edge,
and composites them with a simulated ChemDraw 23 canvas (multi-color Ring Fills, Atom/Bond Highlight,
12x Eyedropper Loupe, and ChemDraw Colors menu dropdown) into an optimized animated GIF.
"""

import argparse
import math
import os
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DEMO_DIR = ROOT / "demo"
DEMO_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_CDXML = Path(r"C:\Users\mdzot\Desktop\20-iso-veratramine.cdxml")

EDGE_PATHS = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]
EDGE = next(p for p in EDGE_PATHS if os.path.exists(p))

# ---- 1. Capture real addin/main.html UI states via headless Edge ----

UI_W, UI_H = 408, 824

UI_STATES = [
    ("ui_0_init", "#004488", 0, [], 'Ready. Pick any color or click "Pick Screen Color".', ""),
    ("ui_1_picked", "#EECC66", 6, [], "Picked #EECC66 from screen.", "success"),
    ("ui_2_ring1", "#EECC66", 6, ["#EECC66"], "Filled 1 ring(s) with #EECC66.", "success"),
    ("ui_3_ring2", "#6699CC", 6, ["#EECC66", "#6699CC"], "Filled 1 ring(s) with #6699CC.", "success"),
    ("ui_4_highlight", "#EE99AA", 3, ["#EECC66", "#6699CC", "#EE99AA"], "Highlighted 3 selected element(s) with #EE99AA.", "success"),
    ("ui_5_addall", "#004488", 0, ["#004488", "#6699CC", "#994455", "#EE99AA", "#997700", "#EECC66", "#111827"], "Added 4 color(s) from My Saved Swatches to ChemDraw Custom Colors.", "success"),
]


def hex_to_cdxml_color(hx):
    hx = hx.lstrip("#")
    r = int(hx[0:2], 16) / 255.0
    g = int(hx[2:4], 16) / 255.0
    b = int(hx[4:6], 16) / 255.0
    return f'<color r="{r:.4f}" g="{g:.4f}" b="{b:.4f}"/>'


def build_mock_cdxml(custom_hexes):
    base = (
        '<color r="1" g="1" b="1"/><color r="0" g="0" b="0"/>'
        '<color r="1" g="0" b="0"/><color r="1" g="1" b="0"/>'
        '<color r="0" g="1" b="0"/><color r="0" g="1" b="1"/>'
        '<color r="0" g="0" b="1"/><color r="1" g="0" b="1"/>'
    )
    extra = "".join(hex_to_cdxml_color(h) for h in custom_hexes)
    return f'<?xml version="1.0" encoding="UTF-8" ?><CDXML><colortable>{base}{extra}</colortable><page id="1"/></CDXML>'


def build_mock_sel_cdxml(count):
    if count <= 0:
        return '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"/></CDXML>'
    nodes = "".join(f'<n id="{i+1}" p="{i*10} 0"/>' for i in range(count))
    return f'<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><fragment id="99">{nodes}</fragment></page></CDXML>'


def capture_ui_states(tmp_dir):
    tmp_profile = tmp_dir / "edge_profile"
    captured = {}
    btn_coords = {}
    main_uri = (ROOT / "addin" / "main.html").as_uri()
    for idx, (name, hx, sel_cnt, doc_hexes, status_msg, status_lvl) in enumerate(UI_STATES):
        out_png = tmp_dir / f"{name}.png"
        harness = tmp_dir / f"_{name}.html"
        doc_xml = build_mock_cdxml(doc_hexes).replace("\\", "\\\\").replace("'", "\\'")
        sel_xml = build_mock_sel_cdxml(sel_cnt).replace("\\", "\\\\").replace("'", "\\'")
        status_esc = status_msg.replace("\\", "\\\\").replace("'", "\\'")
        harness.write_text(f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
html, body {{ margin: 0; padding: 0; overflow: hidden; background: #f3f5f8; }}
iframe {{ border: none; width: {UI_W}px; height: {UI_H}px; display: block; }}
</style></head><body>
<iframe id="f" src="{main_uri}"></iframe>
<script>
var f = document.getElementById('f');
f.addEventListener('load', function() {{
    var w = f.contentWindow;
    var d = f.contentDocument;
    w.ChemDrawAPI = {{
        version: '1.0',
        window: {{ setDefaultSize: function(){{}}, resizeTo: function(){{}} }},
        activeDocument: {{
            getCDXML: function() {{ return '{doc_xml}'; }},
            selection: {{
                isEmpty: function() {{ return {str(sel_cnt == 0).lower()}; }},
                getCDXML: function() {{ return '{sel_xml}'; }},
                onChange: function() {{}}
            }}
        }}
    }};
    d.getElementById('refreshDocBtn').click();
    var hexIn = d.getElementById('hexInput');
    hexIn.value = '{hx}';
    hexIn.dispatchEvent(new w.Event('input', {{ bubbles: true }}));
    hexIn.dispatchEvent(new w.Event('blur', {{ bubbles: true }}));
    var sb = d.getElementById('statusBar');
    sb.textContent = '{status_esc}';
    sb.className = 'status-bar' + ('{status_lvl}' ? ' {status_lvl}' : '');
}});
</script></body></html>""", encoding="utf-8")

        url = harness.as_uri()
        subprocess.run(
            [
                EDGE,
                "--headless=new",
                "--disable-gpu",
                "--allow-file-access-from-files",
                f"--user-data-dir={tmp_profile}",
                "--force-device-scale-factor=1",
                f"--window-size={UI_W},{UI_H}",
                "--virtual-time-budget=1500",
                f"--screenshot={out_png}",
                url,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        harness.unlink(missing_ok=True)
        captured[name] = Image.open(out_png).convert("RGBA")
    return captured


# ---- 2. Dynamic CDXML Parser & Ring Detector ----

ELEMENT_LABELS = {
    "1": "H",
    "7": "N",
    "8": "O",
    "9": "F",
    "15": "P",
    "16": "S",
    "17": "Cl",
    "35": "Br",
    "53": "I",
}


def format_display_label(raw_label, label_align):
    """Apply ChemDraw right-aligned chemical formula reversal (e.g., OH -> HO, NH -> HN)."""
    if label_align == "Right" and raw_label in ("OH", "NH", "SH"):
        return raw_label[::-1]
    return raw_label


def find_rings(nodes, bonds, max_len=8):
    """Detect minimal rings via shortest-cycle-per-bond BFS (matching cdxml-color.js)."""
    adj = {nid: [] for nid in nodes}
    for b in bonds:
        u, v = b["B"], b["E"]
        if u in adj and v in adj:
            adj[u].append(v)
            adj[v].append(u)

    seen_sets = set()
    raw_cycles = []
    for b in bonds:
        u, v = b["B"], b["E"]
        if u not in adj or v not in adj:
            continue
        # Shortest path from u to v without using direct edge (u, v)
        q = deque([[u]])
        visited = {u}
        found = None
        while q:
            path = q.popleft()
            if len(path) >= max_len:
                continue
            cur = path[-1]
            for nxt in adj[cur]:
                if cur == u and nxt == v:
                    continue
                if nxt == v:
                    found = path + [v]
                    break
                if nxt not in visited:
                    visited.add(nxt)
                    q.append(path + [nxt])
            if found:
                break
        if found and len(found) >= 3:
            key = frozenset(found)
            if key not in seen_sets:
                seen_sets.add(key)
                raw_cycles.append(found)

    # Sort rings left-to-right by centroid x, then top-to-bottom by centroid y
    ring_infos = []
    for cyc in raw_cycles:
        cx = sum(nodes[nid]["x"] for nid in cyc) / len(cyc)
        cy = sum(nodes[nid]["y"] for nid in cyc) / len(cyc)
        ring_infos.append((cx, cy, cyc))
    ring_infos.sort(key=lambda item: (item[0], item[1]))

    rings = {}
    for idx, (cx, cy, cyc) in enumerate(ring_infos):
        name = chr(ord("A") + idx) if idx < 26 else f"R{idx + 1}"
        rings[name] = {
            "name": name,
            "nodes": cyc,
            "node_set": set(cyc),
            "cx": cx,
            "cy": cy,
        }
    return rings


def parse_cdxml_fragment(cdxml_path):
    """Parse direct-child <n> and <b> elements from <page>/<fragment> in a CDXML file."""
    cdxml_path = Path(cdxml_path)
    if not cdxml_path.exists():
        raise FileNotFoundError(f"CDXML file not found: {cdxml_path}")

    tree = ET.parse(cdxml_path)
    root = tree.getroot()
    frag = root.find("./page/fragment")
    if frag is None:
        raise ValueError(f"No <page>/<fragment> found in {cdxml_path}")

    nodes = {}
    # Direct-child lookup ONLY so nested Nickname <fragment> subtrees are not double-counted
    for n_el in frag.findall("n"):
        nid = n_el.attrib["id"]
        p_parts = n_el.attrib["p"].split()
        x, y = float(p_parts[0]), float(p_parts[1])
        elem = n_el.attrib.get("Element", "6")
        node_type = n_el.attrib.get("NodeType", "")
        t_el = n_el.find("t")
        raw_label = ""
        label_align = "Left"
        if t_el is not None:
            raw_label = "".join(s.text or "" for s in t_el.findall("s")).strip()
            label_align = t_el.attrib.get("LabelAlignment", "Left")
        elif elem != "6":
            raw_label = ELEMENT_LABELS.get(elem, "")

        disp_label = format_display_label(raw_label, label_align)
        nodes[nid] = {
            "id": nid,
            "x": x,
            "y": y,
            "element": elem,
            "node_type": node_type,
            "raw_label": raw_label,
            "label": disp_label,
            "label_align": label_align,
        }

    bonds = []
    for b_el in frag.findall("b"):
        bid = b_el.attrib["id"]
        b_id = b_el.attrib["B"]
        e_id = b_el.attrib["E"]
        if b_id not in nodes or e_id not in nodes:
            continue
        order = int(b_el.attrib.get("Order", "1"))
        display = b_el.attrib.get("Display", "")
        bonds.append({
            "id": bid,
            "B": b_id,
            "E": e_id,
            "order": order,
            "display": display,
        })

    rings = find_rings(nodes, bonds)

    # Precompute enclosing ring with highest double-bond count for each bond
    ring_double_counts = {}
    for rname, rinfo in rings.items():
        nset = rinfo["node_set"]
        cnt = sum(1 for b in bonds if b["order"] == 2 and b["B"] in nset and b["E"] in nset)
        ring_double_counts[rname] = cnt

    for b in bonds:
        enclosing = [
            rname for rname, rinfo in rings.items()
            if b["B"] in rinfo["node_set"] and b["E"] in rinfo["node_set"]
        ]
        if enclosing:
            enclosing.sort(key=lambda rn: (-ring_double_counts[rn], -len(rings[rn]["nodes"]), rn))
            b["enclosing_ring"] = enclosing[0]
        else:
            b["enclosing_ring"] = None

    return {
        "name": cdxml_path.name,
        "nodes": nodes,
        "bonds": bonds,
        "rings": rings,
    }


# ---- 3. Drawing Helpers (2x supersampled ChemDraw canvas + dynamic CDXML renderer) ----

def load_font(size, bold=False):
    candidates = (
        [r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"]
        if bold
        else [r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf"]
    )
    for c in candidates:
        if os.path.exists(c):
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def load_mono_font(size, bold=False):
    candidates = (
        [r"C:\Windows\Fonts\consolab.ttf", r"C:\Windows\Fonts\lucon.ttf"]
        if bold
        else [r"C:\Windows\Fonts\consola.ttf", r"C:\Windows\Fonts\lucon.ttf"]
    )
    for c in candidates:
        if os.path.exists(c):
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def hex_rgb(hx):
    hx = hx.lstrip("#")
    return (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))


def lerp(a, b, t):
    return a + (b - a) * t


def ease_in_out(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def draw_thick_line(draw, p1, p2, color, width):
    draw.line([p1, p2], fill=color, width=width)
    r = width / 2.0
    for px, py in (p1, p2):
        draw.ellipse([px - r, py - r, px + r, py + r], fill=color)


def clip_segment_to_box(p1, p2, box, from_start=True):
    """Return clipped endpoint outside axis-aligned box (x0, y0, x1, y1)."""
    x0, y0, x1, y1 = box
    ax, ay = (p1 if from_start else p2)
    bx, by = (p2 if from_start else p1)
    dx, dy = bx - ax, by - ay
    if not (x0 <= ax <= x1 and y0 <= ay <= y1):
        return (ax, ay)
    t_max = 0.0
    if dx > 1e-6:
        t_max = max(t_max, min(1.0, (x1 - ax) / dx))
    elif dx < -1e-6:
        t_max = max(t_max, min(1.0, (x0 - ax) / dx))
    if dy > 1e-6:
        t_max = max(t_max, min(1.0, (y1 - ay) / dy))
    elif dy < -1e-6:
        t_max = max(t_max, min(1.0, (y0 - ay) / dy))
    # Pick smallest positive exit t across the 4 box boundaries
    candidates = []
    for edge_t in (
        (x0 - ax) / dx if abs(dx) > 1e-6 else None,
        (x1 - ax) / dx if abs(dx) > 1e-6 else None,
        (y0 - ay) / dy if abs(dy) > 1e-6 else None,
        (y1 - ay) / dy if abs(dy) > 1e-6 else None,
    ):
        if edge_t is not None and 0.0 < edge_t < 0.95:
            cx, cy = ax + edge_t * dx, ay + edge_t * dy
            if x0 - 0.5 <= cx <= x1 + 0.5 and y0 - 0.5 <= cy <= y1 + 0.5:
                candidates.append(edge_t)
    if not candidates:
        return (ax, ay)
    t_exit = min(candidates)
    return (ax + t_exit * dx, ay + t_exit * dy)


def draw_cdxml_molecule(w, h, mol, ring_fills, highlight_bonds, selected_ring=None, selected_bonds=None):
    """Render parsed CDXML molecule at 2x supersampling for crisp ChemDraw aesthetics."""
    ss = 2
    img = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    nodes = mol["nodes"]
    bonds = mol["bonds"]
    rings = mol["rings"]

    xs = [n["x"] for n in nodes.values()]
    ys = [n["y"] for n in nodes.values()]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    mol_w = max(1.0, max_x - min_x)
    mol_h = max(1.0, max_y - min_y)

    # Fit molecule in region below Colors dropdown (dd bottom ~280) and above Reference card (y ~702)
    target_x0, target_x1 = 148.0, w - 76.0
    target_y0, target_y1 = 304.0, h - 134.0
    mol_scale = min((target_x1 - target_x0) / mol_w, (target_y1 - target_y0) / mol_h, 2.55)
    drawn_w = mol_w * mol_scale
    drawn_h = mol_h * mol_scale
    off_x = target_x0 + ((target_x1 - target_x0) - drawn_w) * 0.5 - min_x * mol_scale
    off_y = target_y0 + ((target_y1 - target_y0) - drawn_h) * 0.5 - min_y * mol_scale

    pts = {
        nid: ((n["x"] * mol_scale + off_x) * ss, (n["y"] * mol_scale + off_y) * ss)
        for nid, n in nodes.items()
    }

    # Pre-measure label placements and padded clipping boxes
    f_atom = load_font(int(round(17 * ss)), bold=False)
    label_specs = {}
    for nid, n in nodes.items():
        lbl = n["label"]
        if not lbl:
            continue
        px, py = pts[nid]
        b0 = draw.textbbox((0, 0), lbl, font=f_atom)
        tw = b0[2] - b0[0]
        th = b0[3] - b0[1]
        if len(lbl) == 1:
            tx = px - tw * 0.5 - b0[0]
        elif n["label_align"] == "Right":
            last_w = draw.textlength(lbl[-1], font=f_atom)
            tx = px - (tw - last_w * 0.5) - b0[0]
        else:
            first_w = draw.textlength(lbl[0], font=f_atom)
            tx = px - first_w * 0.5 - b0[0]
        ty = py - th * 0.52 - b0[1]
        tb = draw.textbbox((tx, ty), lbl, font=f_atom)
        pad = 3.2 * ss
        label_specs[nid] = {
            "text": lbl,
            "pos": (tx, ty),
            "box": (tb[0] - pad, tb[1] - pad, tb[2] + pad, tb[3] + pad),
        }

    # 1. Ring Fills (translucent ChemDraw ColoredMolecularArea)
    for rname, hx in ring_fills.items():
        if hx and rname in rings:
            poly = [pts[nid] for nid in rings[rname]["nodes"]]
            rgb = hex_rgb(hx)
            draw.polygon(poly, fill=(rgb[0], rgb[1], rgb[2], 155))

    # 2. Selection tint (soft blue ChemDraw selection aura)
    if selected_ring and selected_ring in rings:
        poly = [pts[nid] for nid in rings[selected_ring]["nodes"]]
        draw.polygon(poly, outline=(59, 130, 246, 200), fill=(59, 130, 246, 36))
        for i in range(len(poly)):
            p1, p2 = poly[i], poly[(i + 1) % len(poly)]
            draw_thick_line(draw, p1, p2, (59, 130, 246, 90), int(10 * ss))

    bond_map = {b["id"]: b for b in bonds}
    if selected_bonds:
        for bid in selected_bonds:
            b = bond_map.get(bid)
            if b:
                draw_thick_line(draw, pts[b["B"]], pts[b["E"]], (59, 130, 246, 95), int(14 * ss))

    # 3. Atom/Bond Highlights (ChemDraw highlightColor rounded halo)
    if highlight_bonds:
        hx, h_ids = highlight_bonds
        rgb = hex_rgb(hx)
        for bid in h_ids:
            b = bond_map.get(bid)
            if b:
                draw_thick_line(draw, pts[b["B"]], pts[b["E"]], (rgb[0], rgb[1], rgb[2], 185), int(15 * ss))

    # 4. Bonds (ACS 1996 crisp dark charcoal)
    bond_color = (17, 24, 39, 255)
    bw = max(2, int(round(2.4 * ss)))
    for b in bonds:
        b_id, e_id = b["B"], b["E"]
        p1, p2 = pts[b_id], pts[e_id]
        tp1, tp2 = p1, p2
        if b_id in label_specs:
            tp1 = clip_segment_to_box(tp1, tp2, label_specs[b_id]["box"], from_start=True)
        if e_id in label_specs:
            tp2 = clip_segment_to_box(tp1, tp2, label_specs[e_id]["box"], from_start=False)

        dx = tp2[0] - tp1[0]
        dy = tp2[1] - tp1[1]
        length = math.hypot(dx, dy)
        if length < 1e-3:
            continue
        nx, ny = -dy / length, dx / length

        disp = b["display"]
        if disp == "WedgeBegin":
            hw_start = 0.65 * ss
            hw_end = 3.8 * ss
            poly = [
                (tp1[0] + nx * hw_start, tp1[1] + ny * hw_start),
                (tp2[0] + nx * hw_end, tp2[1] + ny * hw_end),
                (tp2[0] - nx * hw_end, tp2[1] - ny * hw_end),
                (tp1[0] - nx * hw_start, tp1[1] - ny * hw_start),
            ]
            draw.polygon(poly, fill=bond_color)
        elif disp == "Hash":
            num_ticks = 6
            tick_w = max(2, int(round(1.7 * ss)))
            for ti in range(num_ticks):
                frac = lerp(0.10, 0.94, ti / max(1, num_ticks - 1))
                hx_c = lerp(tp1[0], tp2[0], frac)
                hy_c = lerp(tp1[1], tp2[1], frac)
                hw = lerp(0.9 * ss, 3.8 * ss, frac)
                draw.line(
                    [(hx_c + nx * hw, hy_c + ny * hw), (hx_c - nx * hw, hy_c - ny * hw)],
                    fill=bond_color,
                    width=tick_w,
                )
        else:
            draw_thick_line(draw, tp1, tp2, bond_color, bw)
            if b["order"] == 2:
                # Offset inward toward enclosing ring centroid (preferring aromatic ring)
                rname = b["enclosing_ring"]
                if rname and rname in rings:
                    rnodes = rings[rname]["nodes"]
                    rcx = sum(pts[nid][0] for nid in rnodes) / len(rnodes)
                    rcy = sum(pts[nid][1] for nid in rnodes) / len(rnodes)
                    midx = 0.5 * (tp1[0] + tp2[0])
                    midy = 0.5 * (tp1[1] + tp2[1])
                    if (rcx - midx) * nx + (rcy - midy) * ny < 0:
                        nx, ny = -nx, -ny
                offset = 5.0 * ss
                sp1 = (tp1[0] + nx * offset, tp1[1] + ny * offset)
                sp2 = (tp2[0] + nx * offset, tp2[1] + ny * offset)
                t_s = 0.13 if b_id not in label_specs else 0.04
                t_e = 0.87 if e_id not in label_specs else 0.96
                dp1 = (lerp(sp1[0], sp2[0], t_s), lerp(sp1[1], sp2[1], t_s))
                dp2 = (lerp(sp1[0], sp2[0], t_e), lerp(sp1[1], sp2[1], t_e))
                draw_thick_line(draw, dp1, dp2, bond_color, bw)

    # 5. Atom & Nickname Labels
    for spec in label_specs.values():
        draw.text(spec["pos"], spec["text"], fill=bond_color, font=f_atom)

    return img.resize((w, h), Image.Resampling.LANCZOS)


def draw_chemdraw_chrome(w, h, doc_title, show_colors_menu=False, doc_palette=None):
    """Draw a clean, authentic Windows ChemDraw 23 window frame + reference palette card."""
    img = Image.new("RGBA", (w, h), (255, 255, 255, 255))
    d = ImageDraw.Draw(img)

    # Title bar
    d.rectangle([0, 0, w, 30], fill=(243, 245, 248, 255))
    d.line([0, 30, w, 30], fill=(214, 220, 229, 255), width=1)
    d.ellipse([10, 7, 24, 21], fill=(22, 163, 74, 255))
    d.text((13, 6), "C", fill=(255, 255, 255, 255), font=load_font(11, bold=True))
    d.text((32, 7), f"ChemDraw Professional - [{doc_title}]", fill=(30, 41, 59, 255), font=load_font(12))

    # Menu bar
    d.rectangle([0, 31, w, 56], fill=(250, 251, 253, 255))
    d.line([0, 56, w, 56], fill=(226, 232, 240, 255), width=1)
    menus = ["File", "Edit", "View", "Object", "Structure", "Text", "Curves", "Colors", "Search", "Add-ins", "Window"]
    mx = 12
    f_menu = load_font(12)
    colors_x = 0
    for m in menus:
        if m == "Colors":
            colors_x = mx
            if show_colors_menu:
                d.rectangle([mx - 5, 33, mx + 42, 55], fill=(219, 234, 254, 255), outline=(147, 197, 253, 255))
        if m == "Add-ins":
            d.rectangle([mx - 5, 33, mx + 48, 55], fill=(239, 246, 255, 255))
        d.text((mx, 36), m, fill=(30, 41, 59, 255), font=f_menu)
        mx += len(m) * 7 + 16

    # Subtle toolbar strip
    d.rectangle([0, 57, w, 84], fill=(248, 250, 252, 255))
    d.line([0, 84, w, 84], fill=(226, 232, 240, 255), width=1)
    d.text((14, 63), "ACS Document 1996   |   150%   |   Ring Fill & Highlight", fill=(100, 116, 139, 255), font=load_font(11))

    # Reference "Paper / Slide Palette" card in bottom-left for eyedropper sampling
    card_x, card_y, card_w, card_h = 20, h - 122, 258, 104
    d.rounded_rectangle([card_x, card_y, card_x + card_w, card_y + card_h], radius=10,
                        fill=(248, 250, 252, 255), outline=(203, 213, 225, 255), width=1)
    d.text((card_x + 12, card_y + 9), "REFERENCE FIGURE (PDF / SLIDE)", fill=(100, 116, 139, 255), font=load_font(10, bold=True))
    ref_swatches = [("#EECC66", "Gold"), ("#6699CC", "Blue"), ("#EE99AA", "Rose"), ("#004488", "Navy")]
    sx = card_x + 14
    for hx, lbl in ref_swatches:
        rgb = hex_rgb(hx)
        d.rounded_rectangle([sx, card_y + 30, sx + 48, card_y + 72], radius=6,
                            fill=(rgb[0], rgb[1], rgb[2], 255), outline=(148, 163, 184, 255), width=1)
        d.text((sx + 6, card_y + 77), lbl, fill=(71, 85, 105, 255), font=load_font(10))
        sx += 58

    # Optional ChemDraw Colors dropdown menu (Payoff frame, sits cleanly above molecule)
    dd_box = None
    if show_colors_menu and doc_palette:
        dd_x, dd_y = colors_x - 5, 56
        dd_w = 198
        dd_h = 34 + len(doc_palette) * 24 + 10
        d.rounded_rectangle([dd_x + 3, dd_y + 4, dd_x + dd_w + 3, dd_y + dd_h + 4], radius=6, fill=(15, 23, 42, 45))
        d.rounded_rectangle([dd_x, dd_y, dd_x + dd_w, dd_y + dd_h], radius=6,
                            fill=(255, 255, 255, 255), outline=(203, 213, 225, 255), width=1)
        d.text((dd_x + 12, dd_y + 9), "Custom Colors (Synced)", fill=(100, 116, 139, 255), font=load_font(11, bold=True))
        d.line([dd_x + 8, dd_y + 28, dd_x + dd_w - 8, dd_y + 28], fill=(226, 232, 240, 255))
        ry = dd_y + 34
        for idx, hx in enumerate(doc_palette):
            rgb = hex_rgb(hx)
            d.rounded_rectangle([dd_x + 12, ry + 2, dd_x + 30, ry + 18], radius=3,
                                fill=(rgb[0], rgb[1], rgb[2], 255), outline=(148, 163, 184, 255))
            d.text((dd_x + 38, ry + 2), f"Custom #{idx + 1}  {hx}", fill=(30, 41, 59, 255), font=load_mono_font(11))
            ry += 24
        dd_box = (dd_x - 4, dd_y - 2, dd_x + dd_w + 8, dd_y + dd_h + 8)

    return img, dd_box


def draw_eyedropper_loupe(base_img, cx, cy):
    """Draw the exact 12x magnifier loupe matching ScreenEyedropper.cs."""
    d = ImageDraw.Draw(base_img)
    W, H = base_img.size
    cx_i, cy_i = int(round(cx)), int(round(cy))
    cx_clamped = max(0, min(W - 1, cx_i))
    cy_clamped = max(0, min(H - 1, cy_i))
    sampled = base_img.getpixel((cx_clamped, cy_clamped))[:3]
    hx = "#{:02X}{:02X}{:02X}".format(*sampled)

    grid_r = 5
    cells = 11
    cell_sz = 11
    zoom_sz = cells * cell_sz
    pad = 8
    footer_h = 40
    box_w = zoom_sz + pad * 2
    box_h = zoom_sz + pad * 2 + footer_h
    lx = cx_i + 22
    ly = cy_i - box_h - 14
    if ly < 52:
        ly = cy_i + 22
    if lx + box_w > W - 12:
        lx = cx_i - box_w - 22

    d.rounded_rectangle([lx + 4, ly + 5, lx + box_w + 4, ly + box_h + 5], radius=8, fill=(0, 0, 0, 90))
    d.rounded_rectangle([lx, ly, lx + box_w, ly + box_h], radius=8,
                        fill=(24, 28, 36, 248), outline=(255, 255, 255, 220), width=2)

    zx, zy = lx + pad, ly + pad
    for dy in range(cells):
        for dx in range(cells):
            sx = max(0, min(W - 1, cx_i + dx - grid_r))
            sy = max(0, min(H - 1, cy_i + dy - grid_r))
            p = base_img.getpixel((sx, sy))[:3]
            px0 = zx + dx * cell_sz
            py0 = zy + dy * cell_sz
            d.rectangle([px0, py0, px0 + cell_sz, py0 + cell_sz], fill=(p[0], p[1], p[2], 255), outline=(255, 255, 255, 35))

    rx = zx + grid_r * cell_sz
    ry = zy + grid_r * cell_sz
    d.rectangle([rx - 1, ry - 1, rx + cell_sz + 1, ry + cell_sz + 1], outline=(0, 0, 0, 255), width=2)
    d.rectangle([rx, ry, rx + cell_sz, ry + cell_sz], outline=(255, 255, 255, 255), width=2)

    fy = zy + zoom_sz + 8
    d.rounded_rectangle([zx, fy, zx + 26, fy + 26], radius=4,
                        fill=(sampled[0], sampled[1], sampled[2], 255), outline=(255, 255, 255, 200))
    d.text((zx + 34, fy - 1), hx, fill=(255, 255, 255, 255), font=load_mono_font(12, bold=True))
    d.text((zx + 34, fy + 15), f"{sampled[0]},{sampled[1]},{sampled[2]}", fill=(185, 200, 215, 255), font=load_font(10))

    d.line([cx_i - 9, cy_i, cx_i + 9, cy_i], fill=(0, 0, 0, 220), width=3)
    d.line([cx_i, cy_i - 9, cx_i, cy_i + 9], fill=(0, 0, 0, 220), width=3)
    d.line([cx_i - 8, cy_i, cx_i + 8, cy_i], fill=(255, 255, 255, 255), width=1)
    d.line([cx_i, cy_i - 8, cx_i, cy_i + 8], fill=(255, 255, 255, 255), width=1)


def draw_cursor(img, x, y, click_pulse=False):
    d = ImageDraw.Draw(img)
    xi, yi = int(round(x)), int(round(y))
    if click_pulse:
        d.ellipse([xi - 14, yi - 14, xi + 14, yi + 14], outline=(0, 68, 136, 210), fill=(102, 153, 204, 70), width=2)
    poly = [
        (xi, yi),
        (xi, yi + 18),
        (xi + 4, yi + 14),
        (xi + 8, yi + 21),
        (xi + 11, yi + 19),
        (xi + 7, yi + 13),
        (xi + 13, yi + 13),
    ]
    d.polygon([(px + 1, py + 1) for px, py in poly], fill=(0, 0, 0, 120))
    d.polygon(poly, fill=(255, 255, 255, 255), outline=(17, 24, 39, 255))


def draw_banner(img, step_text, accent_hex="#004488"):
    d = ImageDraw.Draw(img)
    W, _ = img.size
    font = load_font(15, bold=True)
    bbox = d.textbbox((0, 0), step_text, font=font)
    tw = bbox[2] - bbox[0]
    bw = tw + 40
    bh = 34
    bx = (W - bw) // 2
    by = 11
    d.rounded_rectangle([bx + 2, by + 3, bx + bw + 2, by + bh + 3], radius=17, fill=(15, 23, 42, 65))
    d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=17, fill=(17, 24, 39, 242))
    rgb = hex_rgb(accent_hex)
    d.ellipse([bx + 13, by + 12, bx + 23, by + 22], fill=(rgb[0], rgb[1], rgb[2], 255))
    d.text((bx + 30, by + 7), step_text, fill=(255, 255, 255, 255), font=font)


def pick_highlight_bonds(mol):
    """Select the 20-iso sidechain + C23-OH bonds dynamically (or last-ring bonds fallback)."""
    preferred = ["70751145", "70751146", "70751152"]
    bond_ids = {b["id"] for b in mol["bonds"]}
    if all(bid in bond_ids for bid in preferred):
        return preferred
    ring_names = sorted(mol["rings"].keys())
    if ring_names:
        rset = mol["rings"][ring_names[-1]]["node_set"]
        r_bonds = [b["id"] for b in mol["bonds"] if b["B"] in rset and b["E"] in rset]
        if r_bonds:
            return r_bonds[:3]
    return [b["id"] for b in mol["bonds"][:3]]


def main():
    parser = argparse.ArgumentParser(description="Generate tintZ ChemDraw demo GIF from a CDXML file.")
    parser.add_argument("--cdxml", type=Path, default=DEFAULT_CDXML, help="Path to source .cdxml molecule file")
    args = parser.parse_args()

    mol = parse_cdxml_fragment(args.cdxml)
    ring_names = sorted(mol["rings"].keys())
    print(f"Parsed {mol['name']}: {len(mol['nodes'])} nodes, {len(mol['bonds'])} bonds, {len(ring_names)} rings ({','.join(ring_names)})")

    ring_first = ring_names[0] if ring_names else None
    ring_second = ring_names[3] if len(ring_names) > 3 else (ring_names[-1] if ring_names else None)
    hl_bonds = pick_highlight_bonds(mol)

    print("Capturing real add-in UI states via headless Edge...")
    with tempfile.TemporaryDirectory() as tmp_str:
        ui_imgs = capture_ui_states(Path(tmp_str))

    CD_W, CD_H = 740, UI_H
    CD_X, CD_Y = 12, 56
    UI_X, UI_Y = CD_X + CD_W + 10, 56
    CANVAS_W = UI_X + UI_W + 12
    CANVAS_H = CD_Y + UI_H + 12

    # Key coordinates in composite canvas space (measured at 408x824)
    btn_pick_screen = (UI_X + 216, UI_Y + 34)
    ref_gold = (CD_X + 58, CD_Y + CD_H - 71)
    ref_blue = (CD_X + 116, CD_Y + CD_H - 71)
    btn_ring_fill = (UI_X + 281, UI_Y + 529)
    btn_highlight = (UI_X + 100, UI_Y + 529)
    btn_add_all = (UI_X + 328, UI_Y + 648)
    swatch_blue = (UI_X + 79, UI_Y + 675)
    swatch_rose = (UI_X + 139, UI_Y + 675)

    def compose(ui_key, ring_fills, highlight_bonds, selected_ring, selected_bonds,
                banner, accent, cursor=None, click=False, loupe=False, show_colors_menu=False, doc_palette=None):
        frame = Image.new("RGBA", (CANVAS_W, CANVAS_H), (226, 232, 240, 255))
        cd, dd_box = draw_chemdraw_chrome(
            CD_W, CD_H, doc_title=mol["name"], show_colors_menu=show_colors_menu, doc_palette=doc_palette
        )
        mol_layer = draw_cdxml_molecule(CD_W, CD_H, mol, ring_fills, highlight_bonds, selected_ring, selected_bonds)
        cd = Image.alpha_composite(cd, mol_layer)
        if show_colors_menu and dd_box is not None:
            cd_top, _ = draw_chemdraw_chrome(
                CD_W, CD_H, doc_title=mol["name"], show_colors_menu=True, doc_palette=doc_palette
            )
            cd.alpha_composite(cd_top.crop(dd_box), (dd_box[0], dd_box[1]))

        frame.alpha_composite(cd, (CD_X, CD_Y))
        panel = ui_imgs[ui_key]
        d = ImageDraw.Draw(frame)
        d.rounded_rectangle([UI_X - 1, UI_Y - 1, UI_X + UI_W + 1, UI_Y + UI_H + 1], radius=8,
                            outline=(148, 163, 184, 255), width=2)
        frame.alpha_composite(panel, (UI_X, UI_Y))

        draw_banner(frame, banner, accent_hex=accent)

        if loupe and cursor:
            draw_eyedropper_loupe(frame, cursor[0], cursor[1])
        elif cursor:
            draw_cursor(frame, cursor[0], cursor[1], click_pulse=click)

        return frame.convert("RGB")

    frames = []
    durations = []

    def add_frame(img, ms):
        frames.append(img)
        durations.append(ms)

    def animate_move(p0, p1, steps, ms_per_step, kwargs_fn):
        for i in range(steps):
            t = ease_in_out(i / max(1, steps - 1))
            cx = lerp(p0[0], p1[0], t)
            cy = lerp(p0[1], p1[1], t)
            add_frame(compose(cursor=(cx, cy), **kwargs_fn(t)), ms_per_step)

    # ---- Scene 1: Intro (1.2s) ----
    add_frame(compose(
        "ui_0_init", {}, None, None, None,
        "tintZ — Color Picker & Eyedropper Add-in for ChemDraw (Windows)", "#004488",
        cursor=(UI_X + 180, UI_Y + 200),
    ), 1200)

    # ---- Scene 2: Pain Point 1 — Windows Screen Eyedropper (12x loupe) ----
    animate_move((UI_X + 180, UI_Y + 200), btn_pick_screen, 8, 55, lambda t: dict(
        ui_key="ui_0_init", ring_fills={}, highlight_bonds=None, selected_ring=None, selected_bonds=None,
        banner="1. No Windows eyedropper? Sample any screen pixel (12x loupe)", accent="#EECC66",
    ))
    add_frame(compose(
        "ui_0_init", {}, None, None, None,
        "1. No Windows eyedropper? Sample any screen pixel (12x loupe)", "#EECC66",
        cursor=btn_pick_screen, click=True,
    ), 260)

    animate_move((CD_X + 360, CD_Y + 480), ref_blue, 8, 65, lambda t: dict(
        ui_key="ui_0_init", ring_fills={}, highlight_bonds=None, selected_ring=None, selected_bonds=None,
        banner="1. No Windows eyedropper? Sample any screen pixel (12x loupe)", accent="#6699CC", loupe=True,
    ))
    animate_move(ref_blue, ref_gold, 8, 70, lambda t: dict(
        ui_key="ui_0_init", ring_fills={}, highlight_bonds=None, selected_ring=None, selected_bonds=None,
        banner="1. No Windows eyedropper? Sample any screen pixel (12x loupe)", accent="#EECC66", loupe=True,
    ))
    add_frame(compose(
        "ui_0_init", {}, None, None, None,
        "1. No Windows eyedropper? Sample any screen pixel (12x loupe)", "#EECC66",
        cursor=ref_gold, loupe=True,
    ), 550)
    add_frame(compose(
        "ui_1_picked", {}, None, ring_first, None,
        f"Picked #EECC66 -> Ring {ring_first} selected", "#EECC66",
        cursor=ref_gold, click=True,
    ), 650)

    # ---- Scene 3: Pain Point 2 — Unlimited custom Ring Fills (not limited to 1!) ----
    animate_move(ref_gold, btn_ring_fill, 9, 55, lambda t: dict(
        ui_key="ui_1_picked", ring_fills={}, highlight_bonds=None, selected_ring=ring_first, selected_bonds=None,
        banner="2. Unlimited custom Ring Fills & Highlights (not limited to 1!)", accent="#EECC66",
    ))
    add_frame(compose(
        "ui_2_ring1", {ring_first: "#EECC66"}, None, None, None,
        "2. Unlimited custom Ring Fills & Highlights (not limited to 1!)", "#EECC66",
        cursor=btn_ring_fill, click=True,
    ), 800)

    animate_move(btn_ring_fill, swatch_blue, 7, 55, lambda t: dict(
        ui_key="ui_2_ring1", ring_fills={ring_first: "#EECC66"}, highlight_bonds=None,
        selected_ring=ring_second, selected_bonds=None,
        banner="2. Unlimited custom Ring Fills & Highlights (not limited to 1!)", accent="#6699CC",
    ))
    add_frame(compose(
        "ui_3_ring2", {ring_first: "#EECC66"}, None, ring_second, None,
        "2. Unlimited custom Ring Fills & Highlights (not limited to 1!)", "#6699CC",
        cursor=swatch_blue, click=True,
    ), 350)
    animate_move(swatch_blue, btn_ring_fill, 7, 55, lambda t: dict(
        ui_key="ui_3_ring2", ring_fills={ring_first: "#EECC66"}, highlight_bonds=None,
        selected_ring=ring_second, selected_bonds=None,
        banner="2. Unlimited custom Ring Fills & Highlights (not limited to 1!)", accent="#6699CC",
    ))
    add_frame(compose(
        "ui_3_ring2", {ring_first: "#EECC66", ring_second: "#6699CC"}, None, None, None,
        "2. Unlimited custom Ring Fills & Highlights (not limited to 1!)", "#6699CC",
        cursor=btn_ring_fill, click=True,
    ), 950)

    # ---- Scene 4: Custom Atom/Bond Highlight ----
    fills_two = {ring_first: "#EECC66", ring_second: "#6699CC"}
    animate_move(btn_ring_fill, swatch_rose, 7, 55, lambda t: dict(
        ui_key="ui_3_ring2", ring_fills=fills_two, highlight_bonds=None,
        selected_ring=None, selected_bonds=hl_bonds,
        banner="2. Custom Atom & Bond Highlighting (any color)", accent="#EE99AA",
    ))
    add_frame(compose(
        "ui_4_highlight", fills_two, None, None, hl_bonds,
        "2. Custom Atom & Bond Highlighting (any color)", "#EE99AA",
        cursor=swatch_rose, click=True,
    ), 320)
    animate_move(swatch_rose, btn_highlight, 7, 55, lambda t: dict(
        ui_key="ui_4_highlight", ring_fills=fills_two, highlight_bonds=None,
        selected_ring=None, selected_bonds=hl_bonds,
        banner="2. Custom Atom & Bond Highlighting (any color)", accent="#EE99AA",
    ))
    add_frame(compose(
        "ui_4_highlight", fills_two, ("#EE99AA", hl_bonds), None, None,
        "2. Custom Atom & Bond Highlighting (any color)", "#EE99AA",
        cursor=btn_highlight, click=True,
    ), 1050)

    # ---- Scene 5: Pain Point 3 — Saved palettes never disappear on Windows ----
    full_palette = ["#004488", "#6699CC", "#994455", "#EE99AA", "#997700", "#EECC66", "#111827"]
    animate_move(btn_highlight, btn_add_all, 8, 55, lambda t: dict(
        ui_key="ui_4_highlight", ring_fills=fills_two, highlight_bonds=("#EE99AA", hl_bonds),
        selected_ring=None, selected_bonds=None,
        banner="3. Palettes never vanish on Windows — 1-click Add All to Doc", accent="#004488",
    ))
    add_frame(compose(
        "ui_5_addall", fills_two, ("#EE99AA", hl_bonds), None, None,
        "3. Palettes never vanish on Windows — 1-click Add All to Doc", "#004488",
        cursor=btn_add_all, click=True, show_colors_menu=True, doc_palette=full_palette,
    ), 2400)

    # Save optimized GIF + keyframe preview PNG
    out_gif = DEMO_DIR / "chemdraw_color_picker_demo.gif"
    preview_png = DEMO_DIR / "demo_keyframe_preview.png"
    frames[-1].save(preview_png)

    q_frames = [f.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG) for f in frames]
    q_frames[0].save(
        out_gif,
        save_all=True,
        append_images=q_frames[1:],
        duration=durations,
        loop=0,
        optimize=True,
    )

    size_kb = out_gif.stat().st_size / 1024.0
    total_s = sum(durations) / 1000.0
    print(f"Saved GIF: {out_gif} ({len(frames)} frames, {total_s:.1f}s, {size_kb:.0f} KB)")


if __name__ == "__main__":
    main()
