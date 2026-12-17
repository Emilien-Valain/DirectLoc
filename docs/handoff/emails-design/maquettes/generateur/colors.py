"""OKLCH utilitaires : même règle de bornage que les sites (oklch(from c min(l,X) min(c,Y) h))."""
import math


def _srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _lin_to_srgb(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def hex_to_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def rgb_to_hex(rgb):
    return "#" + "".join(f"{max(0, min(255, round(c * 255))):02X}" for c in rgb)


def rgb_to_oklch(rgb):
    r, g, b = (_srgb_to_lin(c) for c in rgb)
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_, m_, s_ = (math.copysign(abs(x) ** (1 / 3), x) for x in (l, m, s))
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    A = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    return L, math.hypot(A, B), math.degrees(math.atan2(B, A)) % 360


def oklch_to_rgb_lin(L, C, H):
    a = C * math.cos(math.radians(H))
    b = C * math.sin(math.radians(H))
    l_ = L + 0.3963377774 * a + 0.2158037573 * b
    m_ = L - 0.1055613458 * a - 0.0638541728 * b
    s_ = L - 0.0894841775 * a - 1.2914855480 * b
    l, m, s = l_ ** 3, m_ ** 3, s_ ** 3
    return (
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    )


def oklch_to_hex(L, C, H):
    # Hors gamut : on réduit la chroma (comme le navigateur, à peu près).
    for _ in range(60):
        lin = oklch_to_rgb_lin(L, C, H)
        if all(-1e-4 <= c <= 1 + 1e-4 for c in lin):
            break
        C *= 0.95
    return rgb_to_hex(tuple(_lin_to_srgb(max(0, min(1, c))) for c in lin))


def bound(hexc, l_max=None, l_min=None, c_max=None, l_delta=0.0):
    L, C, H = rgb_to_oklch(hex_to_rgb(hexc))
    if l_max is not None:
        L = min(L, l_max)
    if l_min is not None:
        L = max(L, l_min)
    if c_max is not None:
        C = min(C, c_max)
    L += l_delta
    return oklch_to_hex(L, C, H)


def mix(a, b, t):
    """color-mix(in srgb, a t, b)."""
    ra, rb = hex_to_rgb(a), hex_to_rgb(b)
    return rgb_to_hex(tuple(x * t + y * (1 - t) for x, y in zip(ra, rb)))


def lum(hexc):
    r, g, b = (_srgb_to_lin(c) for c in hex_to_rgb(hexc))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)
