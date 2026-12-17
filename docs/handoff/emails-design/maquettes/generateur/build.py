"""Assemble les emails (structure commune) pour chaque monde.

email_html(W, kind) -> document complet tel qu'il partirait (sans police web).
"""
import re
from html import escape as e

from data import HOST, MESSAGES, STAY
from worlds import COND_HEAVY, GROT, Affiche, Carnet, Defilant, Guide, Linge, Postale, Standard, spacer, table

SUBJECTS = {
    "confirmation": f"Confirmation de réservation — {HOST['hotelName']}",
    "rappel": f"Rappel : votre séjour dans 2 jours — {HOST['hotelName']}",
    "merci": f"Merci pour votre séjour — {HOST['hotelName']}",
    "annulation": f"Réservation annulée — {HOST['hotelName']}",
}

PREHEADERS = {
    "confirmation": f"Séjour {STAY['range']} · 2 chambres · {STAY['total']}",
    "rappel": f"Arrivée {STAY['arrival'].replace(' 2027', '')} à partir de {HOST['checkInTime']} · {HOST['address']}",
    "merci": f"Votre facture {STAY['invoice']} est jointe à cet email.",
    "annulation": f"Votre réservation {STAY['range']} a été annulée par l'établissement.",
}

KIND_LABEL = {
    "confirmation": "Confirmation",
    "rappel": "Rappel avant arrivée",
    "merci": "Remerciement",
    "annulation": "Annulation",
}

SITE_URL = f"https://{HOST['domain']}"


# ------------------------------------------------------------------ récap
def recap(W, items):
    rows = []
    rule = W.r_rule()
    total_bg = getattr(W, "total_bg", None)
    for it in items:
        k = it[0]
        if k == "row":
            _, label, value, sub = it
            sub_html = f'<br><span style="{W.r_opt()}">{e(sub)}</span>' if sub else ""
            rows.append(f'<tr><td valign="top" style="padding:13px 0;{rule}{W.r_label()}">{e(label)}</td>'
                        f'<td align="right" valign="top" style="padding:13px 0 13px 16px;text-align:right;{rule}{W.r_value()}">{e(value)}{sub_html}</td></tr>')
        elif k == "room":
            _, num, name, people, price = it
            n = W.room_num(num) if num else ""
            if price:
                ppl = f' <span style="{W.r_opt()}text-transform:none;letter-spacing:0;white-space:nowrap;">· {e(people)}</span>' if people else ""
                pr = e(price)
            else:
                ppl, pr = "", f'<span style="{W.r_value()}">{e(people)}</span>'
            rows.append(f'<tr><td valign="bottom" style="padding:16px 0 10px 0;{rule}{W.r_room()}">{n}{e(name)}{ppl}</td>'
                        f'<td align="right" valign="bottom" style="padding:16px 0 10px 16px;white-space:nowrap;text-align:right;{rule}{W.r_price()}">{pr}</td></tr>')
        elif k == "opt":
            _, label, price = it
            rows.append(f'<tr><td style="padding:9px 0 9px 18px;{rule}{W.r_opt()}">dont {e(label)}</td>'
                        f'<td align="right" style="padding:9px 0 9px 16px;white-space:nowrap;text-align:right;{rule}{W.r_opt()}">{e(price)}</td></tr>')
        elif k == "total":
            _, label, value = it
            if total_bg:
                rows.append(f'<tr><td colspan="2" style="padding:14px 0 0 0;">'
                            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                            f'<td bgcolor="{total_bg}" style="background-color:{total_bg};border-radius:8px 0 0 8px;padding:12px 16px;{W.r_total_label()}">{e(label)}</td>'
                            f'<td align="right" bgcolor="{total_bg}" style="background-color:{total_bg};border-radius:0 8px 8px 0;padding:10px 16px;text-align:right;white-space:nowrap;{W.r_total()}">{e(value)}</td>'
                            f'</tr></table></td></tr>')
            else:
                tr = W.r_total_rule()
                rows.append(f'<tr><td valign="bottom" style="padding:16px 0 0 0;{tr}{W.r_total_label()}">{e(label)}</td>'
                            f'<td align="right" valign="bottom" style="padding:12px 0 0 16px;text-align:right;white-space:nowrap;{tr}{W.r_total()}">{e(value)}</td></tr>')
    return W.recap_wrap(table("".join(rows)))


def facts(W, pairs, on_band=False):
    """Bloc pratique : libellé / valeur alignés à gauche (2 colonnes)."""
    rows = []
    lab = W.f_label()
    val = W.f_value()
    for label, value in pairs:
        rows.append(f'<tr><td class="stack" width="38%" valign="top" style="width:38%;padding:10px 12px 10px 0;{W.f_rule()}{lab}">{e(label)}</td>'
                    f'<td class="stack" valign="top" style="padding:10px 0;{W.f_rule()}{val}">{value}</td></tr>')
    return table("".join(rows))


# ------------------------------------------------------------------ contenu par email
def rooms_items(with_price=True, numbered=True):
    items = []
    many = len(STAY["rooms"]) > 1
    for i, r in enumerate(STAY["rooms"], 1):
        items.append(("room", i if (numbered and many) else 0, r["name"], r["people"], r["total"] if with_price else ""))
        if with_price:
            for o in r["options"]:
                items.append(("opt", o["label"], o["total"]))
    return items


def title_block(W, eyebrow, h1_text, lead, negative=False, two=None):
    out = W.eyebrow(eyebrow, negative=negative)
    if negative and hasattr(W, "h1_neg"):
        out += W.h1_neg(e(h1_text))
    elif two and hasattr(W, "h1_two"):
        out += W.h1_two(*two)
    else:
        out += W.h1(e(h1_text))
    lc = W.lead_color() if hasattr(W, "lead_color") else W.soft
    out += W.p(lead, color=lc, extra="margin:0;")
    return out


def host_paras(kind):
    paras = [e(MESSAGES[kind])] if MESSAGES.get(kind) else []
    if kind in ("confirmation", "rappel"):
        for r in STAY["rooms"]:
            if r["message"]:
                paras.append(f'{e(r["name"])} : {e(r["message"])}')
    return paras


def access_pairs():
    pairs = []
    for line in HOST["accessLines"]:
        if " : " in line:
            a, b = line.split(" : ", 1)
            pairs.append((a, e(b)))
        else:
            pairs.append(("Accès", e(line)))
    return pairs


def content_blocks(W, kind):
    """Liste de (zone, html). zone : 'main' (fond contenu) ou 'band' (Affiche)."""
    H, S = HOST, STAY
    hotel = e(H["hotelName"])
    first = S["first"]
    reply = (f"Une question ? Répondez simplement à cet email : votre message arrive directement "
             f"à {hotel}.")
    B = []
    band = "band" if isinstance(W, Affiche) else "main"

    if kind == "confirmation":
        lead = f"Votre réservation à {W.strong(hotel)} est confirmée. Voici le récapitulatif de votre séjour."
        B.append((band, title_block(W, "Réservation confirmée", f"À {S['arrivalDay']}, {first}.", lead,
                                    two=(f"À {S['arrivalDay']},", f"{first}."))))
        items = [("row", "Arrivée", S["arrival"], f"à partir de {H['checkInTime']}"),
                 ("row", "Départ", S["departure"], f"avant {H['checkOutTime']}"),
                 ("row", "Durée", S["nights"], None)] + rooms_items() + [("total", "Total payé", S["total"])]
        B.append((band, sec(W, "Votre séjour", band) + recap(W, items)))
        B.append(("main", sec(W, "Un mot de la maison") + W.message(host_paras(kind), H["hotelName"])))
        B.append(("main", sec(W, "Pour venir") + facts(W, access_pairs())))
        B.append(("main", W.p(reply, extra="margin:0;")))

    elif kind == "rappel":
        lead = (f"Votre séjour à {W.strong(hotel)} commence dans 2 jours. Voici l'essentiel pour arriver sereinement.")
        B.append((band, title_block(W, "Votre séjour dans 2 jours", f"À {S['arrivalDay']}, {first}.", lead,
                                    two=(f"À {S['arrivalDay']},", f"{first}."))))
        items = [("row", "Arrivée", S["arrival"], f"à partir de {H['checkInTime']}"),
                 ("row", "Départ", S["departure"], f"avant {H['checkOutTime']}"),
                 ("row", "Durée", S["nights"], None)] + rooms_items(with_price=False)
        B.append((band, sec(W, "Votre séjour", band) + recap(W, items)))
        B.append(("main", sec(W, "Un mot de la maison") + W.message(host_paras(kind), H["hotelName"])))
        pairs = [("Adresse", e(H["address"]))] + access_pairs() + [("Téléphone", e(H["phone"]))]
        B.append(("main", sec(W, "Pour venir") + facts(W, pairs)))
        B.append(("main", W.p(reply, extra="margin:0;")))

    elif kind == "merci":
        lead = f"Nous espérons que votre séjour à {W.strong(hotel)} a été agréable."
        B.append((band, title_block(W, "Merci pour votre séjour", f"Merci, {first}.", lead, two=("Merci,", f"{first}."))))
        pairs = [("Séjour", e(S["range"])), ("Chambres", ", ".join(e(r["name"]) for r in S["rooms"])),
                 ("Facture", f"n°&nbsp;{e(S['invoice'])}, en pièce jointe (PDF)")]
        B.append(("main", facts(W, pairs)))
        B.append(("main", sec(W, "Un mot de la maison") + W.message(host_paras(kind), H["hotelName"])))
        B.append(("main", W.p("Votre avis aide d'autres voyageurs à nous trouver et à réserver en direct.")
                  + W.button("Laisser un avis", H["reviewUrl"])))
        B.append(("main", W.p(reply, extra="margin:0;")))

    elif kind == "annulation":
        lead = f"{W.strong(hotel)} a annulé votre réservation {e(S['range'])}."
        B.append((band, title_block(W, "Réservation annulée", "Votre réservation est annulée.", lead, negative=True)))
        items = [("row", "Arrivée prévue", S["arrival"], None), ("row", "Départ prévu", S["departure"], None)] \
            + rooms_items(with_price=False) + [("row", "Motif", "Annulée par l'établissement", None)]
        B.append((band, recap(W, items)))
        B.append(("main", W.p(reply, extra="margin:0;")))
    return B


def sec(W, title, zone="main"):
    if isinstance(W, Affiche):
        return W.sec(title, on_band=(zone == "band"))
    return W.sec(title)


# ------------------------------------------------------------------ pied
def footer(W):
    H = HOST
    soft, strong = W.footer_colors()
    f = W.body_font if not isinstance(W, (Linge, Carnet)) else GROT
    base = f"font-family:{f};font-size:13px;line-height:1.6;color:{soft};"
    coords = " · ".join(e(x) for x in (H["address"], H["phone"], H["email"]) if x)
    return (f'<p style="margin:0 0 4px 0;{base}font-size:15px;font-weight:700;color:{strong};">{e(H["hotelName"])}</p>'
            f'<p style="margin:0 0 4px 0;{base}">{coords}</p>'
            f'<p style="margin:0 0 14px 0;{base}"><a href="{SITE_URL}" style="color:{strong};text-decoration:underline;">{e(H["domain"])}</a></p>'
            f'<p style="margin:0;{base}font-size:12px;">Propulsé par <a href="https://directloc.app" style="color:{soft};text-decoration:underline;">DirectLoc</a></p>')


# ------------------------------------------------------------------ assemblage
def row(html, bg, pad, extra=""):
    bgattr = f' bgcolor="{bg}"' if bg else ""
    bgs = f"background-color:{bg};" if bg else ""
    return f'<tr><td class="px"{bgattr} style="{bgs}padding:{pad};{extra}">{html}</td></tr>'


def column(W, kind):
    rows = []
    px = 40
    blocks = content_blocks(W, kind)
    stamp = None
    if isinstance(W, Postale):
        stamp = {"confirmation": ("Arrivée", "14 mai"), "rappel": ("Arrivée", "14 mai"),
                 "merci": None, "annulation": None}[kind]

    # ---- header
    if isinstance(W, Linge):
        rows.append(f'<tr><td>{W.band()}</td></tr>')
        rows.append(row(W.header(HOST), W.page, f"32px {px}px 8px {px}px"))
    elif isinstance(W, Affiche):
        rows.append(row(W.header(HOST), W.sky, f"40px {px}px 28px {px}px"))
        rows.append(f'<tr><td>{W.landscape()}</td></tr>')
    elif isinstance(W, Guide):
        rows.append(row(W.header(HOST), W.bar, f"22px {px}px 24px {px}px"))
        rows.append(spacer(6, W.accent))
    elif isinstance(W, Defilant):
        rows.append(row(W.header(HOST), W.forest, f"8px 28px 36px 28px"))
    elif isinstance(W, Postale):
        rows.append(row(W.header(HOST, stamp=stamp), W.page, f"8px {px}px 8px {px}px"))
    elif isinstance(W, Standard):
        rows.append(row(W.header(HOST), W.col, "20px 20px 0 20px", "border-radius:24px 24px 0 0;"))
    elif isinstance(W, Carnet):
        rows.append(row(W.header(HOST), W.page, f"8px {px}px 0 {px}px"))
    else:
        rows.append(row(W.header(HOST), W.page, f"8px {px}px 8px {px}px"))

    # ---- contenu : les blocs consécutifs de même fond partagent UNE cellule
    #      (évite les jointures d'un pixel entre cellules de même couleur)
    groups = []
    for zone, html in blocks:
        if groups and groups[-1][0] == zone:
            groups[-1][1].append(html)
        else:
            groups.append((zone, [html]))
    for gi, (zone, htmls) in enumerate(groups):
        inner = "".join(
            f'<tr><td style="padding:0 0 {0 if j == len(htmls) - 1 else 32}px 0;">{h}</td></tr>' for j, h in enumerate(htmls))
        inner = table(inner)
        first, last = gi == 0, gi == len(groups) - 1
        if isinstance(W, Affiche):
            bg = W.band_c if zone == "band" else W.paper
            rows.append(row(inner, bg, f"40px {px}px 40px {px}px"))
        elif isinstance(W, Defilant):
            extra = "border-radius:32px 32px 0 0;" if first else ""
            rows.append(row(inner, W.sheet, f"40px 32px 40px 32px", extra))
        else:
            rows.append(row(inner, W.bg_content(), f"36px {px}px 40px {px}px"))

    # ---- pied
    if isinstance(W, Linge):
        rows.append(f'<tr><td>{W.band()}</td></tr>')
        rows.append(row(footer(W), W.page, f"24px {px}px 8px {px}px"))
    elif isinstance(W, Affiche):
        rows.append(row(footer(W), W.band_c, f"28px {px}px 32px {px}px", f"border-top:1px solid {W.on_band_rule};"))
    elif isinstance(W, Guide):
        rows.append(row(footer(W), W.bar, f"26px {px}px 30px {px}px"))
    elif isinstance(W, Defilant):
        rows.append(row(footer(W), W.night, "28px 32px 32px 32px"))
    elif isinstance(W, Standard):
        rows.append(row(footer(W), W.page, f"24px {px}px 8px {px}px", f"border-top:1px solid {W.rule};"))
    elif isinstance(W, Carnet):
        rows.append(row(footer(W), W.page, f"22px {px}px 8px {px}px", f"border-top:1px solid {W.ink};"))
    elif isinstance(W, Postale):
        rows.append(row(footer(W), W.page, f"22px {px}px 8px {px}px", f"border-top:2px dashed {W.rule};"))
    else:
        rows.append(row(footer(W), W.page, f"24px {px}px 8px {px}px", f"border-top:1px solid {W.rule};"))

    return "".join(rows)


def outer_bg(W):
    return W.page


def body_html(W, kind):
    """Le corps (ce qui va dans <body>), commun email et canvas."""
    pre = PREHEADERS[kind]
    bg = outer_bg(W)
    col_pad = "0" if isinstance(W, (Guide, Affiche)) else "0"
    pad_outer = "0 0 32px 0" if isinstance(W, (Guide, Affiche, Linge)) else "32px 0"
    return (f'<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">{e(pre)}</div>'
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{bg}" style="width:100%;background-color:{bg};">'
            f'<tr><td align="center" style="padding:{pad_outer};">'
            f'<table role="presentation" class="w100" width="600" cellpadding="0" cellspacing="0" border="0" '
            f'style="width:600px;max-width:600px;border-collapse:separate;">{column(W, kind)}</table>'
            f'</td></tr></table>')


HEAD_STYLE = (
    ":root{color-scheme:light only;supported-color-schemes:light only;}"
    "body{margin:0;padding:0;-webkit-text-size-adjust:100%;}"
    "a{text-decoration:underline;}"
    "@media only screen and (max-width:620px){"
    ".w100{width:100%!important;max-width:100%!important;}"
    ".px{padding-left:22px!important;padding-right:22px!important;}"
    ".stack{display:block!important;width:100%!important;}"
    "h1{font-size:34px!important;}"
    "}"
)


def strip_alt(html, canvas):
    rep = {"@@ANTON@@": ", 'Anton'", "@@GELASIO@@": ", 'Gelasio'", "@@ARCHIVOBLACK@@": ", 'Archivo Black'"}
    for k, v in rep.items():
        html = html.replace(k, v if canvas else "")
    return html


def email_html(W, kind):
    body = body_html(W, kind)
    doc = ('<!DOCTYPE html>\n<html lang="fr" xmlns="http://www.w3.org/1999/xhtml">\n<head>\n'
           '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
           '<meta name="x-apple-disable-message-reformatting">\n'
           '<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">\n'
           '<meta name="color-scheme" content="light only">\n<meta name="supported-color-schemes" content="light only">\n'
           f'<title>{e(SUBJECTS[kind])}</title>\n<style>{HEAD_STYLE}</style>\n</head>\n'
           f'<body style="margin:0;padding:0;background-color:{outer_bg(W)};">\n{body}\n</body>\n</html>\n')
    return strip_alt(doc, canvas=False)


# ------------------------------------------------------------------ version texte (port de lib/email-text.ts)
ENT = {"amp": "&", "lt": "<", "gt": ">", "quot": '"', "apos": "'", "nbsp": " ", "euro": "€", "middot": "·", "rarr": "→",
       "rsquo": "’", "laquo": "«", "raquo": "»", "mdash": "—", "times": "×", "eacute": "é", "agrave": "à"}


def _dec(s):
    def f(m):
        c = m.group(1)
        if c[0] == "#":
            return chr(int(c[2:], 16) if c[1] in "xX" else int(c[1:]))
        return ENT.get(c, m.group(0))
    return re.sub(r"&(#x?[0-9a-fA-F]+|[a-zA-Z]+);", f, s)


def html_to_text(html):
    s = re.sub(r"<(head|style|script)[^>]*>[\s\S]*?</\1>", "", html, flags=re.I)
    s = re.sub(r"<!--[\s\S]*?-->", "", s)

    def link(m):
        href, inner = m.group(1), m.group(2)
        label = re.sub(r"<[^>]+>", "", inner).strip()
        url = _dec(href)
        if not url or url.startswith("#"):
            return label
        bare = re.sub(r"^mailto:|^tel:", "", url)
        return bare if (not label or _dec(label) == bare) else f"{label} ({bare})"
    s = re.sub(r'<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)</a>', link, s, flags=re.I)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</td>\s*<td[^>]*>", " : ", s, flags=re.I)
    s = re.sub(r"<li[^>]*>", "\n- ", s, flags=re.I)
    s = re.sub(r"</(p|div|h[1-6]|tr|table|li|ul|ol)>", "\n\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = _dec(s)
    s = re.sub(r"[ \t\u00a0]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip() + "\n"


def stats(html):
    links = re.findall(r'<a\s[^>]*href="([^"]*)"', html)
    imgs = re.findall(r"<img\b", html, flags=re.I)
    ext = re.findall(r"<link\b|@import|@font-face|<script|<iframe|<svg|url\(", html, flags=re.I)
    return {"bytes": len(html.encode("utf-8")), "links": links, "images": len(imgs), "external": len(ext)}
