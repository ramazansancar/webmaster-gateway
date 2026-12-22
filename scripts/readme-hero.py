"""Generate the README hero images for webmaster-gateway.

Writes docs/assets/hero.svg (English) and docs/assets/hero.tr.svg (Turkish).
Run from the repository root after changing the engines or wording:

    python scripts/readme-hero.py docs/assets
"""
import sys
from xml.sax.saxutils import escape

W, H = 1280, 720
SANS = "'Segoe UI', -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif"
MONO = "'Cascadia Code', SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace"

TEXT = {
    "en": {
        "tagline": "One self-hosted gateway for every search engine's webmaster tools",
        "col_left": "YOU AND YOUR AGENTS",
        "col_mid": "YOUR SERVER",
        "col_right": "SEARCH ENGINES",
        "clients": [
            ("AI agents", "MCP tools over stdio"),
            ("Terminal and scripts", "CLI · parallel · batch"),
            ("Apps and dashboards", "REST API · OpenAPI 3.1"),
        ],
        "features": [
            "One schema for every engine",
            "Quotas, retries and caching",
            "Writes and deletes off by default",
            "Credentials stay on your server",
            "JSON, CSV and Markdown reports",
        ],
        "read": "read", "rw": "read · write", "seo": "Technical SEO checks",
        "footer": "Self-hosted · MIT · Node.js 22.18+ · Docker Compose",
        "title": "Webmaster Gateway: AI agents, the CLI and apps reach search engine webmaster tools through one self-hosted gateway",
    },
    "tr": {
        "tagline": "Bütün arama motorlarının webmaster araçları için tek, kendi sunucunuzda çalışan geçit",
        "col_left": "SİZ VE AJANLARINIZ",
        "col_mid": "SİZİN SUNUCUNUZ",
        "col_right": "ARAMA MOTORLARI",
        "clients": [
            ("Yapay zekâ ajanları", "stdio üzerinden MCP araçları"),
            ("Terminal ve betikler", "CLI · paralel · toplu"),
            ("Uygulama ve paneller", "REST API · OpenAPI 3.1"),
        ],
        "features": [
            "Her motor için tek şema",
            "Kota, yeniden deneme, önbellek",
            "Yazma ve silme varsayılan kapalı",
            "Kimlik bilgileri sunucunuzda kalır",
            "JSON, CSV ve Markdown rapor",
        ],
        "read": "okuma", "rw": "okuma · yazma", "seo": "Teknik SEO denetimleri",
        "footer": "Kendi sunucunuzda · MIT · Node.js 22.18+ · Docker Compose",
        "title": "Webmaster Gateway: yapay zekâ ajanları, CLI ve uygulamalar arama motorlarının webmaster araçlarına tek bir geçitten ulaşır",
    },
}

ENGINES = [
    ("Google Search Console", "#4285F4", "rw"),
    ("Google Indexing API", "#34A853", "rw"),
    ("Bing Webmaster Tools", "#00A4EF", "rw"),
    ("Yandex Webmaster", "#FC3F1D", "rw"),
    ("IndexNow", "#F59E0B", "rw"),
    ("Naver Search Advisor", "#03C75A", "rw"),
    ("Seznam Webmaster", "#CC0000", "rw"),
    ("Baidu push", "#2932E1", "rw"),
    ("seo", "#94A3B8", "read"),
]

# Simple line icons (24x24 grid), drawn in the card accent colour.
ICONS = [
    # sparkle / agent
    "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
    # terminal
    "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M7 9l3 3-3 3 M12 15h5",
    # layout / app
    "M4 4h16v16H4z M4 9h16 M9 9v11",
]
ACCENTS = ["#F59E0B", "#FBBF24", "#FCD34D"]


def t(x, y, s, size, fill="#E6EDF7", weight=400, family=SANS, anchor="start", spacing=None, opacity=None):
    extra = f' letter-spacing="{spacing}"' if spacing else ""
    extra += f' opacity="{opacity}"' if opacity else ""
    return (f'<text x="{x}" y="{y}" font-family="{family}" font-size="{size}" font-weight="{weight}" '
            f'fill="{fill}" text-anchor="{anchor}"{extra}>{escape(s)}</text>')


def build(lang):
    L = TEXT[lang]
    o = []
    o.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-labelledby="title">')
    o.append(f'<title id="title">{escape(L["title"])}</title>')
    o.append("""<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#0B1020"/><stop offset="1" stop-color="#151B3A"/>
  </linearGradient>
  <radialGradient id="glow" cx="0.5" cy="0.55" r="0.45">
    <stop offset="0" stop-color="#F59E0B" stop-opacity="0.14"/><stop offset="1" stop-color="#F59E0B" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="core" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#F59E0B"/><stop offset="1" stop-color="#FCD34D"/>
  </linearGradient>
  <!-- userSpaceOnUse: a perfectly horizontal path has a zero-height bounding box, and an
       objectBoundingBox gradient on it does not render. -->
  <linearGradient id="flowL" gradientUnits="userSpaceOnUse" x1="366" y1="0" x2="466" y2="0">
    <stop offset="0" stop-color="#94A3B8" stop-opacity="0.25"/><stop offset="1" stop-color="#F59E0B"/>
  </linearGradient>
  <linearGradient id="flowR" gradientUnits="userSpaceOnUse" x1="812" y1="0" x2="914" y2="0">
    <stop offset="0" stop-color="#F59E0B"/><stop offset="1" stop-color="#F59E0B" stop-opacity="0.25"/>
  </linearGradient>
  <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
    <path d="M32 0H0V32" fill="none" stroke="#FFFFFF" stroke-opacity="0.035"/>
  </pattern>
  <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0 0L10 5L0 10z" fill="#F59E0B"/>
  </marker>
</defs>""")
    o.append(f'<rect width="{W}" height="{H}" rx="24" fill="url(#bg)"/>')
    o.append(f'<rect width="{W}" height="{H}" rx="24" fill="url(#grid)"/>')
    o.append(f'<rect width="{W}" height="{H}" rx="24" fill="url(#glow)"/>')

    # Header: logo mark, wordmark, tagline
    o.append('<g transform="translate(64 52)">')
    o.append('<rect x="0.5" y="0.5" width="63" height="63" rx="15.5" fill="#0F172A" stroke="#334155"/>')
    o.append('<path d="M16 22h32 M20 22v22 M44 22v22 M28 30v14 M36 30v14 M14 46h36" stroke="#F59E0B" stroke-width="4" stroke-linecap="round" fill="none"/>')
    o.append('</g>')
    o.append(t(148, 92, "Webmaster Gateway", 44, "#FFFFFF", 700))
    o.append(t(150, 124, L["tagline"], 19, "#A9B4D0"))

    # Column labels
    o.append(t(64, 196, L["col_left"], 13, "#7D8BB0", 600, spacing="2"))
    o.append(t(640, 196, L["col_mid"], 13, "#7D8BB0", 600, anchor="middle", spacing="2"))
    o.append(t(916, 196, L["col_right"], 13, "#7D8BB0", 600, spacing="2"))

    # Left: clients
    card_h, gap, top = 92, 20, 218
    mid_x, mid_y, mid_w, mid_h = 470, 218, 340, 316
    for i, ((name, sub), icon, accent) in enumerate(zip(L["clients"], ICONS, ACCENTS)):
        y = top + i * (card_h + gap)
        o.append(f'<rect x="64" y="{y}" width="300" height="{card_h}" rx="14" fill="#FFFFFF" fill-opacity="0.04" stroke="#FFFFFF" stroke-opacity="0.10"/>')
        o.append(f'<circle cx="104" cy="{y + card_h / 2}" r="22" fill="{accent}" fill-opacity="0.14"/>')
        o.append(f'<g transform="translate(92 {y + card_h / 2 - 12})"><path d="{icon}" fill="none" stroke="{accent}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></g>')
        o.append(t(140, y + 41, name, 18, "#FFFFFF", 600))
        o.append(t(140, y + 66, sub, 14, "#A9B4D0"))
        cy = y + card_h / 2
        ty = mid_y + 70 + i * 88
        o.append(f'<path d="M366 {cy} C 420 {cy}, 420 {ty}, {mid_x - 4} {ty}" fill="none" stroke="url(#flowL)" stroke-width="2.2" marker-end="url(#arrow)"/>')

    # Centre: gateway core
    o.append(f'<rect x="{mid_x - 6}" y="{mid_y - 6}" width="{mid_w + 12}" height="{mid_h + 12}" rx="22" fill="url(#core)" opacity="0.35"/>')
    o.append(f'<rect x="{mid_x}" y="{mid_y}" width="{mid_w}" height="{mid_h}" rx="18" fill="#0F1530" stroke="url(#core)" stroke-width="2"/>')
    o.append(t(mid_x + mid_w / 2, mid_y + 48, "webmaster-gateway", 22, "#FFFFFF", 700, MONO, "middle"))
    o.append(f'<line x1="{mid_x + 28}" y1="{mid_y + 70}" x2="{mid_x + mid_w - 28}" y2="{mid_y + 70}" stroke="#FFFFFF" stroke-opacity="0.10"/>')
    for i, feature in enumerate(L["features"]):
        y = mid_y + 106 + i * 42
        o.append(f'<circle cx="{mid_x + 40}" cy="{y - 6}" r="9" fill="#F59E0B" fill-opacity="0.16"/>')
        o.append(f'<path d="M{mid_x + 35.5} {y - 6} l3 3 l5.5 -6" fill="none" stroke="#F59E0B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>')
        o.append(t(mid_x + 60, y, feature, 16, "#DCE3F2"))

    # Right: engines
    chip_h, chip_gap, chip_top = 30, 5.75, 218
    for i, (name, color, access) in enumerate(ENGINES):
        y = chip_top + i * (chip_h + chip_gap)
        cy = y + chip_h / 2
        o.append(f'<path d="M{mid_x + mid_w + 2} {mid_y + mid_h / 2} C 862 {mid_y + mid_h / 2}, 862 {cy}, 914 {cy}" fill="none" stroke="url(#flowR)" stroke-width="1.6"/>')
        o.append(f'<rect x="916" y="{y}" width="300" height="{chip_h}" rx="9" fill="#FFFFFF" fill-opacity="0.04" stroke="#FFFFFF" stroke-opacity="0.10"/>')
        o.append(f'<circle cx="934" cy="{cy}" r="5" fill="{color}"/>')
        o.append(t(948, cy + 5, L.get(name, name), 14, "#E6EDF7", 500))
        o.append(t(1204, cy + 4.5, L[access], 11, "#8B98BC", anchor="end"))

    # Footer: command pill and facts
    o.append(f'<rect x="64" y="604" width="420" height="52" rx="12" fill="#05070F" stroke="#FFFFFF" stroke-opacity="0.12"/>')
    o.append(t(88, 637, "$", 17, "#F59E0B", 700, MONO))
    o.append(t(108, 637, "npx -y webmaster-gateway mcp", 17, "#E6EDF7", 500, MONO))
    o.append(t(1216, 637, L["footer"], 15, "#7D8BB0", anchor="end"))
    o.append("</svg>")
    return "\n".join(o) + "\n"


if __name__ == "__main__":
    out = sys.argv[1]
    for lang, name in (("en", "hero.svg"), ("tr", "hero.tr.svg")):
        with open(f"{out}/{name}", "w", encoding="utf-8", newline="\n") as f:
            f.write(build(lang))
