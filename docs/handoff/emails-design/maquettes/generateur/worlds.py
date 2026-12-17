"""Les 8 mondes en version email : tables + styles inline, polices système uniquement.

Chaque monde fournit des styles pour la structure commune (build.py) et son propre header.
Les « @@X@@ » dans les piles de polices sont des polices libres de remplacement ajoutées
UNIQUEMENT dans l'aperçu du canvas (poste Linux sans Impact / Georgia) ; retirées des emails.
"""
from html import escape as e

from colors import bound, mix

# ---------------------------------------------------------------- piles système
COND_HEAVY = "Impact, 'HelveticaNeue-CondensedBlack', 'Arial Narrow Bold', 'sans-serif-condensed'@@ANTON@@, 'Arial Narrow', sans-serif"
COND = "'Arial Narrow', 'HelveticaNeue-CondensedBold', 'Roboto Condensed', 'sans-serif-condensed', Arial, sans-serif"
SERIF = "Georgia@@GELASIO@@, 'Iowan Old Style', 'Times New Roman', serif"
HEAVY = "'Arial Black'@@ARCHIVOBLACK@@, 'Helvetica Neue', Arial, sans-serif"
GROT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
HELV = "'Helvetica Neue', Helvetica, Arial, sans-serif"
VERD = "Verdana, Tahoma, 'DejaVu Sans', 'Segoe UI', sans-serif"
FRANK = "'Franklin Gothic Medium', 'Franklin Gothic Book', 'Libre Franklin', Arial, sans-serif"

TAB = "font-variant-numeric:tabular-nums;"


def st(**kw):
    """st(font_size='16px') -> 'font-size:16px;'"""
    return "".join(f"{k.replace('_', '-')}:{v};" for k, v in kw.items())


def spacer(h, bg=None):
    b = f"background-color:{bg};" if bg else ""
    bgattr = f' bgcolor="{bg}"' if bg else ""
    return f'<tr><td height="{h}"{bgattr} style="height:{h}px;line-height:{h}px;font-size:{h}px;{b}"></td></tr>'


def table(inner, style="", attrs=""):
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;{style}"{attrs}>{inner}</table>'


class World:
    key = dbkey = name = ""
    host_role = ""  # rôle de la couleur de l'hôte
    page = col = "#FFFFFF"
    ink = soft = label = rule = "#000000"
    bad = "#A3261D"
    btn_radius = "0"
    body_font = GROT
    body_size = "16px"
    pad_x = 40

    # ---- typographie de base
    def p(self, text, size=None, color=None, extra=""):
        return (f'<p style="margin:0 0 14px 0;font-family:{self.body_font};font-size:{size or self.body_size};'
                f'line-height:1.55;color:{color or self.ink};{extra}">{text}</p>')

    def strong(self, text):
        return f'<strong style="font-weight:700;">{text}</strong>'

    # ---- blocs à surcharger
    def header(self, H):
        raise NotImplementedError

    def eyebrow(self, text, negative=False):
        c = self.bad if negative else self.label
        return f'<p style="margin:0 0 10px 0;font-family:{GROT};font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:{c};">{e(text)}</p>'

    def h1(self, html):
        return f'<h1 style="margin:0 0 16px 0;font-family:{GROT};font-size:34px;line-height:1.1;font-weight:700;color:{self.ink};">{html}</h1>'

    def sec(self, title):
        return f'<h2 style="margin:0 0 12px 0;font-family:{GROT};font-size:18px;font-weight:700;color:{self.ink};">{e(title)}</h2>'

    # récap : styles par rôle
    def r_label(self):
        return st(font_family=self.body_font, font_size="15px", color=self.soft)

    def r_value(self):
        return st(font_family=self.body_font, font_size="15px", color=self.ink, font_weight="600") + TAB

    def r_room(self):
        return st(font_family=self.body_font, font_size="16px", color=self.ink, font_weight="700")

    def r_price(self):
        return st(font_family=self.body_font, font_size="16px", color=self.ink, font_weight="700") + TAB

    def r_opt(self):
        return st(font_family=self.body_font, font_size="14px", color=self.soft) + TAB

    def r_total_label(self):
        return st(font_family=self.body_font, font_size="15px", color=self.ink, font_weight="700")

    def r_total(self):
        return st(font_family=self.body_font, font_size="24px", color=self.ink, font_weight="700") + TAB

    def r_rule(self):
        return f"border-bottom:1px solid {self.rule};"

    def r_total_rule(self):
        return f"border-top:2px solid {self.ink};"

    def room_num(self, i):
        return ""

    # bloc pratique (toujours sur le fond clair du monde)
    def f_label(self):
        return self.r_label()

    def f_value(self):
        return self.r_value()

    def f_rule(self):
        return self.r_rule()

    def recap_wrap(self, tbl):
        return tbl

    def message(self, paras, sign):
        body = "".join(self.p(x) for x in paras)
        return body + self.p(f"— {e(sign)}", color=self.soft, extra="margin:0;")

    def button(self, label, url):
        raise NotImplementedError

    def chip(self, text, color):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:6px 12px;'
                f'border:1.5px solid {color};border-radius:999px;font-family:{GROT};font-size:13px;font-weight:700;color:{color};">'
                f'{e(text)}</td></tr></table>')

    def footer_colors(self):
        return self.soft, self.ink

    # zones de fond : header, contenu, pied
    def bg_content(self):
        return self.col

    def bg_footer(self):
        return self.page


# =====================================================================  PLAQUE
class Plaque(World):
    key, dbkey, name = "plaque", "classic", "La Plaque émaillée"

    def __init__(self, primary="#1F3B7A", secondary="#D8D3C6"):
        self.enamel = bound(primary, l_max=0.42)
        sec = bound(secondary, l_min=0.85, c_max=0.04)
        self.page = mix(sec, "#D3CDBF", 0.45)
        self.col = self.page
        self.white = "#FBFAF6"
        self.red = "#B5342B"
        self.ink, self.soft, self.label, self.rule = "#222428", "#46474C", "#46474C", "#8A8478"
        self.bad = "#A3261E"
        self.body_font = VERD
        self.body_size = "15px"
        self.total_bg = self.enamel
        self.host_role = f"émail des plaques (header, en-têtes de section, ligne total), L ≤ 0,42 → {self.enamel} ; secondaire = mur, 45 % vers Limestone → {self.page}"

    def plate(self, inner, bg, filet, pad="16px 22px", radius=14):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td bgcolor="{bg}" style="background-color:{bg};border-radius:{radius}px;padding:6px;">'
                f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td style="border:2px solid {filet};border-radius:{radius - 5}px;padding:{pad};">{inner}</td></tr></table>'
                f'</td></tr></table>')

    def header(self, H):
        inner = (f'<p style="margin:0;font-family:{COND};font-size:34px;line-height:1.05;font-weight:700;letter-spacing:0.03em;'
                 f'text-transform:uppercase;color:{self.white};text-align:center;">{e(H["hotelName"])}</p>'
                 f'<p style="margin:8px 0 0 0;font-family:{COND};font-size:14px;font-weight:700;letter-spacing:0.12em;'
                 f'text-transform:uppercase;color:{self.white};text-align:center;">{e(H["city"])}</p>')
        return self.plate(inner, self.enamel, self.white, pad="20px 24px")

    def eyebrow(self, text, negative=False):
        bg = self.ink if negative else self.enamel
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px 0;"><tr>'
                f'<td bgcolor="{bg}" style="background-color:{bg};border-radius:6px;padding:5px 12px;font-family:{COND};font-size:14px;'
                f'font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:{self.white};">{e(text)}</td></tr></table>')

    def h1(self, html):
        return (f'<h1 style="margin:0 0 14px 0;font-family:{COND};font-size:40px;line-height:1.02;font-weight:700;'
                f'letter-spacing:0.03em;text-transform:uppercase;color:{self.ink};">{html}</h1>')

    def sec(self, title):
        return (f'<h2 style="margin:0 0 12px 0;font-family:{COND};font-size:20px;font-weight:700;letter-spacing:0.06em;'
                f'text-transform:uppercase;color:{self.enamel};">{e(title)}</h2>')

    def r_label(self):
        return st(font_family=COND, font_size="15px", font_weight="700", letter_spacing="0.05em", text_transform="uppercase", color=self.soft)

    def r_value(self):
        return st(font_family=VERD, font_size="15px", color=self.ink) + TAB

    def r_room(self):
        return st(font_family=COND, font_size="19px", font_weight="700", letter_spacing="0.04em", text_transform="uppercase", color=self.ink)

    def r_price(self):
        return st(font_family=COND, font_size="19px", font_weight="700", letter_spacing="0.03em", color=self.ink) + TAB

    def r_opt(self):
        return st(font_family=VERD, font_size="14px", color=self.soft) + TAB

    def r_total_label(self):
        return st(font_family=COND, font_size="17px", font_weight="700", letter_spacing="0.06em", text_transform="uppercase", color=self.white)

    def r_total(self):
        return st(font_family=COND, font_size="26px", font_weight="700", color=self.white) + TAB

    def r_rule(self):
        return f"border-bottom:1px solid {self.rule};"

    def recap_wrap(self, tbl):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td bgcolor="{self.white}" style="background-color:{self.white};border:1px solid {self.rule};border-radius:14px;padding:8px 22px 18px 22px;">{tbl}</td></tr></table>')

    def message(self, paras, sign):
        body = "".join(self.p(x) for x in paras)
        body += self.p(f"— {e(sign)}", color=self.soft, extra="margin:0;")
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td bgcolor="{self.white}" style="background-color:{self.white};border:1px solid {self.rule};border-radius:14px;padding:20px 22px;">{body}</td></tr></table>')

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                f'<td bgcolor="{self.red}" style="background-color:{self.red};border-radius:10px;padding:4px;">'
                f'<a href="{url}" style="display:block;border:2px solid {self.white};border-radius:7px;padding:12px 26px;font-family:{COND};'
                f'font-size:19px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">{e(label)}</a>'
                f'</td></tr></table>')


# =====================================================================  LINGE
class Linge(World):
    key, dbkey, name = "linge", "boutique", "Le Linge de maison"

    def __init__(self, primary="#B23A3A", secondary="#E2DED3"):
        self.stripe = bound(primary, l_max=0.50)
        self.deep = bound(self.stripe, l_delta=-0.10)
        sec = bound(secondary, l_min=0.85, c_max=0.04)
        self.page = mix(sec, "#D6D4CC", 0.5)
        self.col = self.page
        self.napkin = "#FDFDFB"
        self.ink, self.soft, self.label, self.rule = "#262B36", "#4A4F5A", "#4A4F5A", "#8D8A82"
        self.bad = "#A3261E"
        self.body_font = SERIF
        self.body_size = "17px"
        self.btn_radius = "3px"
        self.host_role = f"rayure tissée + accent, L ≤ 0,50 → {self.stripe} (titres et prix : −0,1 L → {self.deep}) ; secondaire = lin, 50 % vers Flax → {self.page}"

    def band(self):
        s = self.stripe
        return table(spacer(12, s) + spacer(6) + spacer(4, s) + spacer(6) + spacer(12, s))

    def header(self, H):
        mono = (f'<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 auto;"><tr>'
                f'<td width="64" height="64" align="center" valign="middle" style="width:64px;height:64px;border:1.5px dashed {self.stripe};border-radius:50%;'
                f'font-family:{HEAVY};font-size:22px;font-weight:900;letter-spacing:-0.02em;color:{self.deep};">{e(H["initials"])}</td></tr></table>')
        name = (f'<p style="margin:16px 0 0 0;font-family:{HEAVY};font-size:32px;line-height:1.05;font-weight:900;letter-spacing:-0.03em;'
                f'color:{self.deep};text-align:center;">{e(H["hotelName"])}</p>'
                f'<p style="margin:8px 0 0 0;font-family:{GROT};font-size:14px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;'
                f'color:{self.soft};text-align:center;">{e(H["city"])}</p>')
        return mono + name

    def eyebrow(self, text, negative=False):
        c = self.ink if negative else self.deep
        return f'<p style="margin:0 0 10px 0;font-family:{HEAVY};font-size:15px;font-weight:900;letter-spacing:0.01em;color:{c};">{e(text)}</p>'

    def h1(self, html):
        return (f'<h1 style="margin:0 0 14px 0;font-family:{HEAVY};font-size:36px;line-height:1.05;font-weight:900;'
                f'letter-spacing:-0.025em;color:{self.ink};">{html}</h1>')

    def sec(self, title):
        s = self.stripe
        mini = (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="48" style="width:48px;margin:0 0 10px 0;">'
                f'{spacer(4, s)}{spacer(3)}{spacer(4, s)}</table>')
        return mini + f'<h2 style="margin:0 0 12px 0;font-family:{HEAVY};font-size:20px;font-weight:900;letter-spacing:-0.01em;color:{self.deep};">{e(title)}</h2>'

    def r_label(self):
        return st(font_family=SERIF, font_size="16px", color=self.soft)

    def r_value(self):
        return st(font_family=SERIF, font_size="16px", color=self.ink) + TAB

    def r_room(self):
        return st(font_family=HEAVY, font_size="17px", font_weight="900", letter_spacing="-0.01em", color=self.ink)

    def r_price(self):
        return st(font_family=HEAVY, font_size="17px", font_weight="900", color=self.deep) + TAB

    def r_opt(self):
        return st(font_family=SERIF, font_size="15px", color=self.soft) + TAB

    def r_total_label(self):
        return st(font_family=HEAVY, font_size="17px", font_weight="900", color=self.ink)

    def r_total(self):
        return st(font_family=HEAVY, font_size="26px", font_weight="900", letter_spacing="-0.02em", color=self.deep) + TAB

    def r_rule(self):
        return f"border-bottom:1px dashed {self.rule};"

    def r_total_rule(self):
        return f"border-top:2px solid {self.ink};"

    def napkin_card(self, inner):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'{spacer(10, self.stripe)}'
                f'<tr><td bgcolor="{self.napkin}" style="background-color:{self.napkin};padding:6px;">'
                f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td style="border:1.5px dashed {self.rule};padding:14px 20px 18px 20px;">{inner}</td></tr></table>'
                f'</td></tr></table>')

    def recap_wrap(self, tbl):
        return self.napkin_card(tbl)

    def message(self, paras, sign):
        body = "".join(self.p(x, size="19px", extra="line-height:1.6;") for x in paras)
        body += f'<p style="margin:0;font-family:{HEAVY};font-size:15px;font-weight:900;color:{self.deep};">{e(sign)}</p>'
        return self.napkin_card(body)

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                f'<td bgcolor="{self.stripe}" style="background-color:{self.stripe};border-radius:3px;">'
                f'<a href="{url}" style="display:block;padding:15px 28px;font-family:{HEAVY};font-size:17px;font-weight:900;'
                f'color:#FFFFFF;text-decoration:none;">{e(label)}</a></td></tr></table>')


# =====================================================================  AFFICHE
class Affiche(World):
    key, dbkey, name = "affiche", "affiche", "L'Affiche touristique"

    def __init__(self, primary="#1F3B57", secondary="#F2B33D"):
        self.band_c = bound(primary, l_max=0.36)
        self.sky = bound(secondary, l_min=0.80)
        self.paper = "#F7F0E1"
        self.red = "#C4462F"
        self.greens = ["#6F9A5B", "#3E7A4F", "#2B5E3A", "#1D4429"]
        self.page = self.sky
        self.col = self.paper
        self.ink = self.band_c
        self.soft = self.band_c
        self.label = self.band_c
        self.rule = mix(self.band_c, self.paper, 0.55)
        self.on_band_soft = mix(self.paper, self.band_c, 0.85)
        self.on_band_rule = mix(self.paper, self.band_c, 0.35)
        self.bad = "#9E2B1B"
        self.body_font = FRANK
        self.host_role = f"bandeau bas + encre, L ≤ 0,36 → {self.band_c} ; secondaire = ciel, L ≥ 0,80 → {self.sky}"

    def header(self, H):
        return (f'<p style="margin:0 0 8px 0;font-family:{FRANK};font-size:14px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:{self.band_c};">{e(H["city"])}</p>'
                f'<p style="margin:0;font-family:{COND_HEAVY};font-size:60px;line-height:0.92;font-weight:400;letter-spacing:0.01em;'
                f'text-transform:uppercase;color:{self.band_c};">{e(H["hotelName"])}</p>')

    def landscape(self):
        g = self.greens
        return table(spacer(10, g[0]) + spacer(12, g[1]) + spacer(14, g[2]) + spacer(18, g[3]))

    # titre et récap vivent sur le bandeau
    def eyebrow(self, text, negative=False):
        c = self.paper
        return f'<p style="margin:0 0 10px 0;font-family:{FRANK};font-size:14px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:{self.sky};">{e(text)}</p>'

    def h1(self, html):
        return (f'<h1 style="margin:0 0 14px 0;font-family:{COND_HEAVY};font-size:50px;line-height:0.95;font-weight:400;'
                f'letter-spacing:0.01em;text-transform:uppercase;color:{self.paper};">{html}</h1>')

    def lead_color(self):
        return self.paper

    def sec(self, title, on_band=False):
        c = self.sky if on_band else self.band_c
        return (f'<h2 style="margin:0 0 10px 0;font-family:{COND_HEAVY};font-size:30px;line-height:1;font-weight:400;'
                f'letter-spacing:0.02em;text-transform:uppercase;color:{c};">{e(title)}</h2>')

    def r_label(self):
        return st(font_family=FRANK, font_size="14px", font_weight="700", letter_spacing="0.1em", text_transform="uppercase", color=self.on_band_soft)

    def r_value(self):
        return st(font_family=FRANK, font_size="16px", color=self.paper) + TAB

    def r_room(self):
        return st(font_family=COND_HEAVY, font_size="26px", line_height="1", font_weight="400", letter_spacing="0.02em", text_transform="uppercase", color=self.paper)

    def r_price(self):
        return st(font_family=COND_HEAVY, font_size="26px", line_height="1", font_weight="400", color=self.paper) + TAB

    def r_opt(self):
        return st(font_family=FRANK, font_size="14px", color=self.on_band_soft) + TAB

    def r_total_label(self):
        return st(font_family=FRANK, font_size="15px", font_weight="700", letter_spacing="0.1em", text_transform="uppercase", color=self.sky)

    def r_total(self):
        return st(font_family=COND_HEAVY, font_size="40px", line_height="1", font_weight="400", color=self.sky) + TAB

    def r_rule(self):
        return f"border-bottom:1px solid {self.on_band_rule};"

    def r_total_rule(self):
        return f"border-top:2px solid {self.sky};"

    def f_label(self):
        return st(font_family=FRANK, font_size="14px", font_weight="700", letter_spacing="0.1em", text_transform="uppercase", color=self.band_c)

    def f_value(self):
        return st(font_family=FRANK, font_size="16px", color=self.band_c) + TAB

    def f_rule(self):
        return f"border-bottom:1px solid {self.rule};"

    def message(self, paras, sign):
        body = "".join(self.p(x, size="17px") for x in paras)
        return body + f'<p style="margin:0;font-family:{COND_HEAVY};font-size:24px;font-weight:400;letter-spacing:0.02em;text-transform:uppercase;color:{self.band_c};">{e(sign)}</p>'

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
                f'<td bgcolor="{self.red}" style="background-color:{self.red};">'
                f'<a href="{url}" style="display:block;padding:13px 30px;font-family:{COND_HEAVY};font-size:24px;font-weight:400;'
                f'letter-spacing:0.03em;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">{e(label)}</a></td></tr></table>')

    def footer_colors(self):
        return self.on_band_soft, self.paper


# =====================================================================  CLASSIQUE
class Standard(World):
    key, dbkey, name = "standard", "standard", "Classique"

    def __init__(self, primary="#2A5C40", secondary=None):
        self.brand = bound(primary, l_max=0.42)
        self.deep = bound(self.brand, l_delta=-0.08)
        self.tint = mix(self.brand, "#FFFFFF", 0.07)
        self.page = "#FAFAF9"
        self.col = "#FFFFFF"
        self.ink, self.soft, self.label, self.rule = "#1C1917", "#57534E", "#57534E", "#E7E5E4"
        self.bad = "#B91C1C"
        self.btn_radius = "12px"
        self.host_role = f"marque : pastille, bandeau, bouton, prix, L ≤ 0,42 → {self.brand} (CSS du site ; le DESIGN.md dit 0,45) ; secondaire non utilisée"

    def header(self, H):
        tile = (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                f'<td width="48" height="48" align="center" valign="middle" bgcolor="#FFFFFF" style="width:48px;height:48px;background-color:#FFFFFF;border-radius:12px;'
                f'font-family:{GROT};font-size:18px;font-weight:700;color:{self.brand};">{e(H["initials"])}</td></tr></table>')
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td bgcolor="{self.brand}" style="background-color:{self.brand};border-radius:18px;padding:28px 28px 30px 28px;">'
                f'{tile}'
                f'<p style="margin:18px 0 0 0;font-family:{GROT};font-size:30px;line-height:1.1;font-weight:700;letter-spacing:-0.025em;color:#FFFFFF;">{e(H["hotelName"])}</p>'
                f'<p style="margin:6px 0 0 0;font-family:{GROT};font-size:15px;color:#FFFFFF;">{e(H["city"])}</p>'
                f'</td></tr></table>')

    def eyebrow(self, text, negative=False):
        c = self.bad if negative else self.brand
        bg = "#FEF2F2" if negative else self.tint
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 14px 0;"><tr>'
                f'<td bgcolor="{bg}" style="background-color:{bg};border-radius:999px;padding:6px 14px;font-family:{GROT};font-size:13px;font-weight:600;color:{c};">{e(text)}</td></tr></table>')

    def h1(self, html):
        return f'<h1 style="margin:0 0 14px 0;font-family:{GROT};font-size:34px;line-height:1.08;font-weight:700;letter-spacing:-0.025em;color:{self.ink};">{html}</h1>'

    def r_price(self):
        return st(font_family=GROT, font_size="16px", color=self.ink, font_weight="700") + TAB

    def r_total(self):
        return st(font_family=GROT, font_size="26px", color=self.brand, font_weight="700", letter_spacing="-0.02em") + TAB

    def r_total_rule(self):
        return f"border-top:1px solid {self.ink};"

    def recap_wrap(self, tbl):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td style="border:1px solid {self.rule};border-radius:18px;padding:8px 24px 20px 24px;">{tbl}</td></tr></table>')

    def message(self, paras, sign):
        body = "".join(self.p(x) for x in paras) + self.p(f"— {e(sign)}", color=self.soft, extra="margin:0;")
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td bgcolor="{self.tint}" style="background-color:{self.tint};border-radius:18px;padding:22px 24px;">{body}</td></tr></table>')

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                f'<td bgcolor="{self.brand}" style="background-color:{self.brand};border-radius:12px;">'
                f'<a href="{url}" style="display:block;padding:15px 28px;font-family:{GROT};font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none;">{e(label)}</a>'
                f'</td></tr></table>')


# =====================================================================  CARNET
class Carnet(World):
    key, dbkey, name = "carnet", "carnet", "Le Carnet"

    def __init__(self, primary="#2F6B47", secondary=None):
        self.accent = bound(primary, l_max=0.48, c_max=0.16)
        self.page = "#F5F1E9"
        self.col = self.page
        self.raised = "#FFFDF8"
        self.ink, self.soft, self.label, self.rule = "#1F1B16", "#4A4237", "#6B604F", "#CFC6B6"
        self.bad = "#A3261D"
        self.body_font = SERIF
        self.body_size = "17px"
        self.btn_radius = "999px"
        self.host_role = f"l'unique accent : ligne italique du titre, numéros, prix total, bouton pilule, L ≤ 0,48, C ≤ 0,16 → {self.accent}"

    def header(self, H):
        return (f'<p style="margin:0;font-family:{SERIF};font-size:30px;line-height:1.1;font-style:italic;color:{self.ink};text-align:center;">{e(H["hotelName"])}</p>'
                f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">{spacer(1, self.ink)}</table>')

    def eyebrow(self, text, negative=False, place=None):
        c = self.bad if negative else self.label
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;"><tr>'
                f'<td style="white-space:nowrap;padding-right:14px;font-family:{GROT};font-size:12px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:{c};">{e(text)}</td>'
                f'<td width="100%" valign="middle" style="border-bottom:1px solid {self.rule};"></td></tr></table>')

    def h1(self, html):
        return f'<h1 style="margin:0 0 18px 0;font-family:{SERIF};font-size:50px;line-height:0.98;font-weight:400;letter-spacing:-0.02em;color:{self.ink};">{html}</h1>'

    def h1_neg(self, html):
        return f'<h1 style="margin:0 0 18px 0;font-family:{SERIF};font-size:38px;line-height:1.05;font-weight:400;letter-spacing:-0.01em;color:{self.ink};">{html}</h1>'

    def h1_two(self, a, b):
        return self.h1(f'{e(a)}<br><em style="font-style:italic;color:{self.accent};">{e(b)}</em>')

    def sec(self, title):
        return (f'<h2 style="margin:0 0 4px 0;padding-bottom:10px;border-bottom:1px solid {self.ink};font-family:{SERIF};font-size:26px;'
                f'font-weight:400;font-style:italic;color:{self.ink};">{e(title)}</h2>')

    def r_label(self):
        return st(font_family=GROT, font_size="12px", font_weight="600", letter_spacing="0.1em", text_transform="uppercase", color=self.label)

    def r_value(self):
        return st(font_family=SERIF, font_size="17px", color=self.ink) + TAB

    def r_room(self):
        return st(font_family=SERIF, font_size="20px", color=self.ink)

    def r_price(self):
        return st(font_family=SERIF, font_size="18px", color=self.ink) + TAB

    def r_opt(self):
        return st(font_family=SERIF, font_size="15px", font_style="italic", color=self.soft) + TAB

    def r_total_label(self):
        return st(font_family=GROT, font_size="12px", font_weight="600", letter_spacing="0.1em", text_transform="uppercase", color=self.ink)

    def r_total(self):
        return st(font_family=SERIF, font_size="30px", color=self.accent) + TAB

    def r_total_rule(self):
        return f"border-top:1px solid {self.ink};"

    def room_num(self, i):
        return f'<span style="font-family:{SERIF};font-style:italic;color:{self.accent};">N°{i:02d}</span>&nbsp;&nbsp;'

    def recap_wrap(self, tbl):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
                f'<tr><td bgcolor="{self.raised}" style="background-color:{self.raised};border:1px solid {self.rule};padding:6px 24px 20px 24px;">{tbl}</td></tr></table>')

    def message(self, paras, sign):
        body = "".join(self.p(x, size="22px", extra="font-style:italic;line-height:1.45;") for x in paras[:1])
        body += "".join(self.p(x, size="17px", color=self.soft) for x in paras[1:])
        body += f'<p style="margin:0;font-family:{GROT};font-size:12px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:{self.label};">— {e(sign)}</p>'
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
                f'<td style="border-top:1px solid {self.ink};border-bottom:1px solid {self.ink};padding:24px 0 22px 0;">{body}</td></tr></table>')

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                f'<td bgcolor="{self.accent}" style="background-color:{self.accent};border-radius:999px;">'
                f'<a href="{url}" style="display:block;padding:14px 30px;font-family:{GROT};font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none;">{e(label)}</a>'
                f'</td></tr></table>')


# =====================================================================  GUIDE
class Guide(World):
    key, dbkey, name = "guide", "guide", "Le Guide du parc"

    def __init__(self, primary="#2F6B47", secondary=None):
        self.accent = bound(primary, l_max=0.48, c_max=0.16)
        self.bar = "#111111"
        self.page = "#FBFAF7"
        self.col = self.page
        self.ink, self.soft, self.label, self.rule = "#1B1B1B", "#3D3D3D", "#5F5F5F", "#D8D4CA"
        self.on_bar = "#BDBDBD"
        self.bad = "#A3261D"
        self.body_font = HELV
        self.host_role = f"bande sous la barre noire, numéros, chiffres clés, bouton, L ≤ 0,48, C ≤ 0,16 → {self.accent}"

    def header(self, H):
        return (f'<p style="margin:0 0 6px 0;font-family:{HELV};font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:{self.on_bar};">{e(H["city"])}</p>'
                f'<p style="margin:0;font-family:{HELV};font-size:32px;line-height:1.05;font-weight:800;letter-spacing:-0.02em;color:#FFFFFF;">{e(H["hotelName"])}</p>')

    def eyebrow(self, text, negative=False):
        c = self.bad if negative else self.label
        return f'<p style="margin:0 0 10px 0;font-family:{HELV};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:{c};">{e(text)}</p>'

    def h1(self, html):
        return f'<h1 style="margin:0 0 14px 0;font-family:{HELV};font-size:38px;line-height:1.02;font-weight:800;letter-spacing:-0.025em;color:{self.ink};">{html}</h1>'

    def sec(self, title):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px 0;">{spacer(6, self.bar)}</table>'
                f'<h2 style="margin:0 0 8px 0;font-family:{HELV};font-size:24px;line-height:1.1;font-weight:800;letter-spacing:-0.02em;color:{self.ink};">{e(title)}</h2>')

    def r_label(self):
        return st(font_family=HELV, font_size="12px", font_weight="700", letter_spacing="0.06em", text_transform="uppercase", color=self.label)

    def r_value(self):
        return st(font_family=HELV, font_size="16px", font_weight="600", color=self.ink) + TAB

    def r_room(self):
        return st(font_family=HELV, font_size="17px", font_weight="800", color=self.ink)

    def r_price(self):
        return st(font_family=HELV, font_size="17px", font_weight="700", color=self.ink) + TAB

    def r_opt(self):
        return st(font_family=SERIF, font_size="15px", color=self.soft) + TAB

    def r_total_label(self):
        return st(font_family=HELV, font_size="12px", font_weight="700", letter_spacing="0.06em", text_transform="uppercase", color=self.ink)

    def r_total(self):
        return st(font_family=HELV, font_size="30px", font_weight="800", letter_spacing="-0.02em", color=self.accent) + TAB

    def r_total_rule(self):
        return f"border-top:1px solid {self.bar};"

    def room_num(self, i):
        return f'<span style="color:{self.accent};">N°{i}</span>&nbsp;&nbsp;'

    def recap_wrap(self, tbl):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
                f'<tr><td style="border-top:1px solid {self.bar};border-bottom:1px solid {self.bar};padding:0 0 6px 0;">{tbl}</td></tr></table>')

    def footer_colors(self):
        return self.on_bar, "#FFFFFF"

    def message(self, paras, sign):
        body = "".join(self.p(x, size="18px", extra=f"font-family:{SERIF};") for x in paras)
        return body + f'<p style="margin:0;font-family:{SERIF};font-size:17px;font-style:italic;color:{self.accent};">{e(sign)}</p>'

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
                f'<td bgcolor="{self.accent}" style="background-color:{self.accent};">'
                f'<a href="{url}" style="display:block;padding:15px 28px;font-family:{HELV};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;">{e(label)}</a>'
                f'</td></tr></table>')


# =====================================================================  DÉFILANT
class Defilant(World):
    key, dbkey, name = "defilant", "defilant", "Le Défilant"

    def __init__(self, primary=None, secondary=None):
        self.forest = "#2F6B47"
        self.neon = "#D9FF5C"
        self.night = "#0D1A12"
        self.sheet = "#F2F0E8"
        self.on_acc = "#E9F5EC"
        self.lab_dark = "#8FB59B"
        self.soft_dark = "#C7DCCD"
        self.rule_dark = "#2A3D30"
        self.page = self.forest
        self.col = self.sheet
        self.ink, self.soft, self.label, self.rule = "#0D1A12", "#3D4A40", "#3D4A40", "#C9C6BA"
        self.bad = "#A3261D"
        self.btn_radius = "999px"
        self.host_role = "aucun : le fond Forest #2F6B47 et le Néon #D9FF5C sont fixes (comme sur le site, la couleur de l'hôte est ignorée)"

    def header(self, H):
        pill = (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 18px 0;"><tr>'
                f'<td style="border:1.5px solid {self.on_acc};border-radius:999px;padding:6px 14px;font-family:{GROT};font-size:13px;font-weight:600;'
                f'letter-spacing:0.04em;text-transform:uppercase;color:{self.on_acc};">{e(H["city"])}</td></tr></table>')
        return pill + (f'<p style="margin:0;font-family:{COND_HEAVY};font-size:64px;line-height:0.9;font-weight:400;letter-spacing:0;'
                       f'text-transform:uppercase;color:{self.neon};">{e(H["hotelName"])}</p>')

    def eyebrow(self, text, negative=False):
        c = self.bad if negative else self.forest
        return f'<p style="margin:0 0 10px 0;font-family:{GROT};font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:{c};">{e(text)}</p>'

    def h1(self, html):
        return (f'<h1 style="margin:0 0 14px 0;font-family:{COND_HEAVY};font-size:54px;line-height:0.95;font-weight:400;'
                f'text-transform:uppercase;color:{self.night};">{html}</h1>')

    def h1_neg(self, html):
        return (f'<h1 style="margin:0 0 14px 0;font-family:{COND_HEAVY};font-size:38px;line-height:1;font-weight:400;'
                f'text-transform:uppercase;color:{self.night};">{html}</h1>')

    def sec(self, title):
        return (f'<h2 style="margin:0 0 12px 0;font-family:{COND_HEAVY};font-size:30px;line-height:1;font-weight:400;'
                f'text-transform:uppercase;color:{self.night};">{e(title)}</h2>')

    def r_label(self):
        return st(font_family=GROT, font_size="12px", font_weight="700", letter_spacing="0.08em", text_transform="uppercase", color=self.lab_dark)

    def r_value(self):
        return st(font_family=GROT, font_size="16px", font_weight="500", color=self.on_acc) + TAB

    def r_room(self):
        return st(font_family=COND_HEAVY, font_size="28px", line_height="1", font_weight="400", text_transform="uppercase", color=self.on_acc)

    def f_label(self):
        return st(font_family=GROT, font_size="12px", font_weight="700", letter_spacing="0.08em", text_transform="uppercase", color=self.soft)

    def f_value(self):
        return st(font_family=GROT, font_size="16px", font_weight="600", color=self.night) + TAB

    def f_rule(self):
        return f"border-bottom:1px solid {self.rule};"

    def r_price(self):
        return st(font_family=GROT, font_size="17px", font_weight="700", color=self.on_acc) + TAB

    def r_opt(self):
        return st(font_family=GROT, font_size="14px", color=self.soft_dark) + TAB

    def r_total_label(self):
        return st(font_family=GROT, font_size="12px", font_weight="700", letter_spacing="0.08em", text_transform="uppercase", color=self.neon)

    def r_total(self):
        return st(font_family=COND_HEAVY, font_size="44px", line_height="1", font_weight="400", color=self.neon) + TAB

    def r_rule(self):
        return f"border-bottom:1px solid {self.rule_dark};"

    def r_total_rule(self):
        return f"border-top:1px solid {self.neon};"

    def room_num(self, i):
        return f'<span style="color:{self.lab_dark};">{i:02d}</span>&nbsp;&nbsp;'

    def recap_wrap(self, tbl):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">'
                f'<tr><td bgcolor="{self.night}" style="background-color:{self.night};border-radius:24px;padding:10px 26px 24px 26px;">{tbl}</td></tr></table>')

    def message(self, paras, sign):
        body = "".join(self.p(x, size="21px", extra="font-weight:600;line-height:1.4;letter-spacing:-0.01em;") for x in paras[:1])
        body += "".join(self.p(x, size="17px", color=self.soft) for x in paras[1:])
        return body + f'<p style="margin:0;font-family:{COND_HEAVY};font-size:22px;font-weight:400;text-transform:uppercase;color:{self.forest};">{e(sign)}</p>'

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                f'<td bgcolor="{self.neon}" style="background-color:{self.neon};border-radius:999px;">'
                f'<a href="{url}" style="display:block;padding:16px 32px;font-family:{GROT};font-size:17px;font-weight:700;color:{self.night};text-decoration:none;">{e(label)}</a>'
                f'</td></tr></table>')

    def footer_colors(self):
        return self.soft_dark, self.on_acc


# =====================================================================  POSTALE
class Postale(World):
    key, dbkey, name = "postale", "postale", "La Carte postale"

    def __init__(self, primary="#2F6B47", secondary=None):
        self.accent = bound(primary, l_max=0.47, c_max=0.16)
        self.stamp = "#C23B26"
        self.sun = "#E2A13A"
        self.page = "#F6ECD9"
        self.col = self.page
        self.card = "#FFFAF0"
        self.ink, self.soft, self.label = "#1D2A44", "#4A5570", "#4A5570"
        self.rule = mix(self.ink, self.card, 0.35)
        self.bad = "#A3261D"
        self.body_font = GROT
        self.host_role = f"lettres du lieu, prix total, signature, L ≤ 0,47, C ≤ 0,16 → {self.accent} ; Rouge timbre #C23B26 fixe pour le bouton et le cachet"

    def card_box(self, inner, pad="22px 24px", shadow=6):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
                f'<tr><td bgcolor="{self.card}" style="background-color:{self.card};border:2px solid {self.ink};'
                f'border-right-width:{shadow}px;border-bottom-width:{shadow}px;padding:{pad};">{inner}</td></tr></table>')

    def header(self, H, stamp=("Arrivée", "14 mai")):
        left = (f'<p style="margin:0;font-family:{SERIF};font-size:22px;font-style:italic;color:{self.ink};">Bons baisers de</p>'
                f'<p style="margin:2px 0 0 0;font-family:{COND_HEAVY};font-size:72px;line-height:0.95;font-weight:400;letter-spacing:0.01em;'
                f'text-transform:uppercase;color:{self.accent};text-shadow:3px 3px 0 {self.ink};">{e(H["city"])}</p>'
                f'<p style="margin:10px 0 0 0;font-family:{GROT};font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:{self.soft};">{e(H["hotelName"])}</p>')
        right = ""
        if stamp:
            right = (f'<table role="presentation" align="right" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>'
                     f'<td width="96" height="96" align="center" valign="middle" style="width:96px;height:96px;border:2px solid {self.stamp};border-radius:50%;">'
                     f'<p style="margin:0;font-family:{GROT};font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:{self.stamp};">{e(stamp[0])}</p>'
                     f'<p style="margin:2px 0 0 0;font-family:{COND_HEAVY};font-size:22px;line-height:1;font-weight:400;text-transform:uppercase;color:{self.stamp};">{e(stamp[1])}</p>'
                     f'</td></tr></table>')
        inner = (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
                 f'<td class="stack" valign="bottom">{left}</td>'
                 f'<td class="stack" width="110" valign="top" style="width:110px;">{right}</td></tr></table>')
        return self.card_box(inner, pad="24px 24px 22px 26px", shadow=8)

    def eyebrow(self, text, negative=False):
        c = self.bad if negative else self.soft
        return f'<p style="margin:0 0 10px 0;font-family:{GROT};font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:{c};">{e(text)}</p>'

    def h1(self, html):
        return f'<h1 style="margin:0 0 14px 0;font-family:{SERIF};font-size:42px;line-height:1.05;font-weight:400;font-style:italic;color:{self.ink};">{html}</h1>'

    def sec(self, title):
        return f'<h2 style="margin:0 0 10px 0;font-family:{GROT};font-size:13px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:{self.ink};">{e(title)}</h2>'

    def r_label(self):
        return st(font_family=GROT, font_size="12px", font_weight="700", letter_spacing="0.1em", text_transform="uppercase", color=self.soft)

    def r_value(self):
        return st(font_family=SERIF, font_size="18px", font_style="italic", color=self.ink) + TAB

    def r_room(self):
        return st(font_family=SERIF, font_size="20px", font_style="italic", color=self.ink)

    def r_price(self):
        return st(font_family=GROT, font_size="16px", font_weight="700", color=self.ink) + TAB

    def r_opt(self):
        return st(font_family=GROT, font_size="14px", color=self.soft) + TAB

    def r_total_label(self):
        return st(font_family=GROT, font_size="12px", font_weight="700", letter_spacing="0.12em", text_transform="uppercase", color=self.ink)

    def r_total(self):
        return st(font_family=COND_HEAVY, font_size="38px", line_height="1", font_weight="400", color=self.accent) + TAB

    def r_rule(self):
        return f"border-bottom:1px dashed {self.rule};"

    def r_total_rule(self):
        return f"border-top:2px solid {self.ink};"

    def recap_wrap(self, tbl):
        return self.card_box(tbl, pad="6px 24px 20px 24px")

    def message(self, paras, sign):
        body = "".join(self.p(x, size="20px", extra=f"font-family:{SERIF};font-style:italic;line-height:1.5;") for x in paras)
        body += f'<p style="margin:0;font-family:{SERIF};font-size:22px;font-style:italic;color:{self.accent};">{e(sign)}</p>'
        return self.card_box(body, pad="24px 26px")

    def button(self, label, url):
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
                f'<td bgcolor="{self.stamp}" style="background-color:{self.stamp};border:2px solid {self.ink};border-right-width:5px;border-bottom-width:5px;">'
                f'<a href="{url}" style="display:block;padding:14px 28px;font-family:{GROT};font-size:14px;font-weight:700;letter-spacing:0.12em;'
                f'text-transform:uppercase;color:#FFFFFF;text-decoration:none;">{e(label)}</a></td></tr></table>')


ALL = [Plaque, Linge, Affiche, Standard, Carnet, Guide, Defilant, Postale]
