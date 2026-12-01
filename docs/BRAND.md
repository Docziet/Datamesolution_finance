# Datamesolution Finance — brand implementation

Product name: **Datamesolution Finance** · a product of **Datamesolution Technologies**.

## Palette (CSS variables in `web/src/index.css`)

| Role | Token | Hex | Used for |
|---|---|---|---|
| Primary (from the logo) | `--brand` | `#393185` | Primary buttons, selected chips, user chat bubbles, brand charts |
| Deep navy | `--navy` / `--ink` | `#172033` | Navigation bar, headings, strong text |
| Blue accent | `--blue` | `#2563EB` | Links, focus rings, secondary buttons, projected-forecast line, info states |
| Gold accent | `--gold` | `#F5B800` | Selected-nav indicator, primary hero call-to-action, savings highlights |
| Light lavender | `--lavender` | `#E9E7F5` | Subtle surfaces: quick-add box, chips, progress tracks, empty-state icons |
| Off-white | `--bg` | `#F8FAFC` | Application background |
| White | `--white` | `#FFFFFF` | Cards |

The primary `#393185` was **sampled from the supplied logo** (the most frequent opaque colour in the file).

Semantic colours only (never decorative): green `#15803D / #16A34A` = income, profit, "on track";
red `#DC2626` = expenses, losses, over budget; amber `#92600A` on `#FFF3C4` = caution.

## Typography
Plus Jakarta Sans (headings, figures) and Inter (body) — both bundled via `@fontsource-variable`, so they load offline.
Money uses tabular numerals so columns align.

## Logo files (`web/public/brand/`)
| File | What it is |
|---|---|
| `datame-logo-original.png` | Your supplied logo, untouched (55 × 55 px) |
| `datame-logo.svg` | Vector redraw of the full badge (resolution-independent) — used in the app |
| `datame-mark.svg` | Same badge without the lettering, for tiny sizes / app icons |
| `datame-logo-1024.png` | High-resolution PNG render of the redraw |

**Important:** the original is only 55 px, which cannot be enlarged without blurring, so the vector files are a
faithful *redraw* (same badge, four rising bars, ribbon, indigo colour; lettering converted to outlines in a
slab serif that approximates the original). It is not the original artwork. For print or final brand use, replace
them with the original vector/high-resolution file from your designer — `web/scripts/make-brand-assets.py`
regenerates everything else from it.

App icons (`icon-192/512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon.svg`) are generated from the mark.
