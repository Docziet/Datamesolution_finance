"""Generates the Datamesolution vector logo assets.
The supplied logo is only 55x55px, so it cannot be enlarged without blurring. This redraws it
as a vector (same badge, four rising bars, ribbon, "DATAME" lettering as outlines) in the logo's
own colour sampled from the original (#393185). The untouched original is kept in public/brand/."""
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

INDIGO = "#393185"
font = TTFont("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf")
gs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm
from fontTools.pens.boundsPen import BoundsPen
_bp = BoundsPen(gs); gs[cmap[ord("H")]].draw(_bp); cap = _bp.bounds[3]  # cap height from the glyph "H"

def text_path(text, x0, baseline, width, cap_h):
    adv = sum(gs[cmap[ord(c)]].width for c in text)
    sx, sy = width / adv, cap_h / cap
    pen = SVGPathPen(gs, ntos=lambda v: ("%.2f" % v).rstrip("0").rstrip("."))
    x = 0
    for c in text:
        g = gs[cmap[ord(c)]]
        g.draw(TransformPen(pen, (sx, 0, 0, -sy, x0 + x * sx, baseline)))
        x += g.width
    return pen.getCommands()

BARS = [(10, 18.5, 12), (18.5, 16, 14.5), (27, 13, 17.5), (35.5, 10.6, 19.9)]
def bars(fill="#fff"):
    return "".join(f'<rect x="{x}" y="{y}" width="6.8" height="{h}" rx="2.3" fill="{fill}"/>' for x, y, h in BARS)

def badge(with_text=True):
    body = (
        f'<path d="M1.5 36V27.5a26 26 0 0 1 52 0V36z" fill="{INDIGO}"/>'
        f'<path d="M0.8 35h53.4v13.4H0.8z" fill="{INDIGO}"/>'
        f'<path d="M0.8 48.4C10 52 20 54.3 27.5 54.3S45 52 54.2 48.4z" fill="{INDIGO}"/>'
        '<path d="M4.4 33.6V27.5a23.1 23.1 0 0 1 46.2 0v6.1" fill="none" stroke="#fff" stroke-width=".9" opacity=".9"/>'
        '<path d="M1.5 34.9h52" stroke="#fff" stroke-width=".7" opacity=".85"/>'
        '<rect x="2.2" y="36.2" width="50.6" height="11" fill="none" stroke="#fff" stroke-width=".7" opacity=".9"/>'
        '<path d="M5 49.6C13 52.3 21 53.2 27.5 53.2S42 52.3 50 49.6" fill="none" stroke="#fff" stroke-width=".6" opacity=".6"/>'
        + bars()
    )
    if with_text:
        body += f'<path d="{text_path("DATAME", 6.6, 44.6, 41.6, 6.9)}" fill="#fff" stroke="#fff" stroke-width=".45" stroke-linejoin="round"/>'
    return body

def svg(inner, vb="0 0 55 55", extra=""):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" {extra}>{inner}</svg>'

open("public/brand/datame-logo.svg", "w").write(svg(badge(True), extra='role="img" aria-label="Datamesolution"'))
open("public/brand/datame-mark.svg", "w").write(svg(badge(False), extra='role="img" aria-label="Datamesolution"'))
# favicon: the mark (no tiny text) on a rounded lavender tile for legibility in browser tabs
open("public/favicon.svg", "w").write(svg('<rect width="55" height="55" rx="12" fill="#E9E7F5"/><g transform="translate(6.5 5) scale(.77)">' + badge(False) + "</g>"))
print("svg written")
