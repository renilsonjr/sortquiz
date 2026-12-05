#!/bin/sh
# Rebuild assets/inter-variable.woff2 from a full Inter variable font.
#
# Usage: tools/subset_font.sh path/to/InterVariable.woff2
#
# Development only (needs fontTools: `pip install fonttools brotli`). Start
# from the upstream release (https://github.com/rsms/inter), never from the
# subset already in assets/: what was cut out cannot come back.
#
# The full font is about 350 KB, most of it Cyrillic, Greek, Vietnamese and
# alternate letter designs the app never shows. Kept:
#   - Latin, Latin-1 and Latin Extended-A, so English, Spanish and the
#     accented names people type all draw in Inter;
#   - punctuation, super/subscripts, fractions, arrows, the euro sign, the
#     check and ballot marks;
#   - both axes (weight and optical size);
#   - only the features the browser applies by itself, plus `tnum`, which
#     the stylesheet asks for (font-variant-numeric: tabular-nums).
# A character outside the set falls back to the next font in the stack, as
# emoji already do. Inter's licence (assets/inter-OFL.txt) reserves no font
# name, so the subset keeps the name Inter.
set -eu
pyftsubset "$1" \
  --unicodes="U+0000-00FF,U+0100-017F,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0300-036F,U+2000-206F,U+2070-209F,U+20AC,U+2100-215F,U+2190-21FF,U+2212,U+2215,U+2713,U+2717,U+FEFF,U+FFFD" \
  --layout-features='kern,liga,clig,calt,ccmp,locl,mark,mkmk,rlig,tnum' \
  --flavor=woff2 \
  --output-file="$(dirname "$0")/../assets/inter-variable.woff2"
