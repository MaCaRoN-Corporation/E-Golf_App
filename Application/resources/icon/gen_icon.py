"""Génère l'icône E-Golf (balle de golf + trait = G, fond noir) en SVG et en vector drawable Android.
Usage : python gen_icon.py  (écrit egolf-icon.svg et ic_launcher_ball.xml ; copier le .xml dans android/app/src/main/res/drawable/)"""
import math

C, R = 54.0, 27.0          # canevas 108 de l'icône adaptative, zone sûre r = 33
K = R / 50.0               # échelle depuis le viewBox 100 du logo du splash


def outline(cx, cy, r0, n=34, depth=0.013, land=0.18, pts=680):
    # silhouette réelle : cuvettes larges et peu profondes séparées par de fines arêtes
    out = []
    for i in range(pts):
        a = 2 * math.pi * i / pts
        x = ((a * n / (2 * math.pi) + 0.5) % 1.0 - 0.5) / ((1 - land) / 2)
        r = r0 * (1 - (depth * math.sqrt(1 - x * x) if abs(x) < 1 else 0.0))
        out.append(f"{cx + r * math.cos(a):.2f},{cy + r * math.sin(a):.2f}")
    return "M" + " L".join(out) + "Z"


def ellipse(cx, cy, rx, ry, deg):
    t = math.radians(deg)
    ex, ey = math.cos(t) * rx, math.sin(t) * rx
    return (f"M{cx-ex:.2f},{cy-ey:.2f}A{rx:.2f},{ry:.2f} {deg:.1f} 1,0 {cx+ex:.2f},{cy+ey:.2f}"
            f"A{rx:.2f},{ry:.2f} {deg:.1f} 1,0 {cx-ex:.2f},{cy-ey:.2f}Z")


# Alvéoles : uniformes sur la sphère (Fibonacci, ~336), projetées vue de face : plus serrées et écrasées vers le bord.
# Chacune = ombre en haut à gauche + reflet en bas à droite.
shadows, lights = [], []
N, golden = 336, math.pi * (3 - math.sqrt(5))
for i in range(N):
    z = 1 - (2 * i + 1) / N
    if z < 0.04:
        continue
    r = math.sqrt(1 - z * z)
    x, y = 50 * r * math.cos(i * golden), 50 * r * math.sin(i * golden)
    deg = math.degrees(math.atan2(y, x))
    rx, ry = (3.6 * z + 0.2) * K, 3.6 * K
    cx, cy = C + x * K, C + y * K
    shadows.append((ellipse(cx - 0.18, cy - 0.18, rx, ry, deg), 0.08 + 0.12 * z))
    lights.append((ellipse(cx + 0.22, cy + 0.22, rx * 0.7, ry * 0.7, deg), 0.35 * z))

ball = outline(C, C, R)
bar_w = 8 * K
stops = [(0, "FFFFFF"), (0.55, "F1F1F1"), (0.85, "D4D4D4"), (1, "B9B9B9")]

svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="512" height="512">',
       '<defs><radialGradient id="s" cx="38%" cy="32%" r="75%">'
       + "".join(f'<stop offset="{o}" stop-color="#{c}"/>' for o, c in stops) + "</radialGradient>",
       f'<clipPath id="c"><path d="{ball}"/></clipPath></defs>',
       '<rect width="108" height="108" fill="#000"/>', f'<path d="{ball}" fill="url(#s)"/>', '<g clip-path="url(#c)">']
svg += [f'<path d="{p}" fill="#000" fill-opacity="{o:.2f}"/>' for p, o in shadows]
svg += [f'<path d="{p}" fill="#fff" fill-opacity="{o:.2f}"/>' for p, o in lights]
svg += ["</g>", f'<path d="M{C},{C}H{C+R}" stroke="#000" stroke-width="{bar_w:.2f}" stroke-linecap="round"/>', "</svg>"]
open("egolf-icon.svg", "w", encoding="utf-8").write("\n".join(svg))

v = ['<?xml version="1.0" encoding="utf-8"?>',
     "<!-- Icone E-Golf : balle de golf + trait = G. Genere par resources/icon/gen_icon.py -->",
     '<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt"',
     '    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">',
     f'    <path android:pathData="{ball}">', '        <aapt:attr name="android:fillColor">',
     f'            <gradient android:type="radial" android:centerX="{C-R+0.76*R:.2f}" android:centerY="{C-R+0.64*R:.2f}" android:gradientRadius="{1.5*R:.2f}">']
v += [f'                <item android:offset="{o}" android:color="#FF{c}"/>' for o, c in stops]
v += ["            </gradient>", "        </aapt:attr>", "    </path>", "    <group>", f'        <clip-path android:pathData="{ball}"/>']
v += [f'        <path android:fillColor="#000000" android:fillAlpha="{o:.2f}" android:pathData="{p}"/>' for p, o in shadows]
v += [f'        <path android:fillColor="#FFFFFF" android:fillAlpha="{o:.2f}" android:pathData="{p}"/>' for p, o in lights]
v += ["    </group>", f'    <path android:strokeColor="#000000" android:strokeWidth="{bar_w:.2f}" android:strokeLineCap="round" android:pathData="M{C},{C}H{C+R}"/>', "</vector>"]
open("ic_launcher_ball.xml", "w", encoding="utf-8").write("\n".join(v))
print(len(shadows), "alvéoles")
