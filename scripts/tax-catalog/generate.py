#!/usr/bin/env python3
"""
Steuer-Testkatalog (TAX-011, TST-041): erzeugt die Fälle mit ihren erwarteten Ergebnissen.

Die erwarteten Werte werden hier unabhängig vom TypeScript-Code berechnet (Python, `decimal`,
kaufmännische Rundung). Der Test `packages/domain/src/billing/tax-catalog.test.ts` rechnet dieselben
Fälle mit `@boho/domain` und vergleicht. Der Fiduciaire prüft die lesbare Fassung
`docs/compliance/tax-test-catalog.md`.

Aufruf: python3 scripts/tax-catalog/generate.py   (schreibt beide Dateien neu; deterministisch)
"""
import json
import pathlib
from decimal import ROUND_HALF_UP, Decimal

ROOT = pathlib.Path(__file__).resolve().parents[2]
JSON_OUT = ROOT / "packages/domain/test-data/tax-catalog.json"
MD_OUT = ROOT / "docs/compliance/tax-test-catalog.md"

# ---------------------------------------------------------------- Steuerklassen (Annahmen, Q-LEG-03)
# Sätze 3/8/14/17 % und der befristete Satzwechsel (Beispiel 2023: 16/13/7 %) dienen nur dazu, die
# Rechenregeln zu prüfen. Welche Klasse welcher Artikelart zugeordnet ist, legt der Fiduciaire fest.
RULES = [
    {"taxClassId": "K03", "saleContext": "ANY", "rateBp": 300, "validFrom": "2000-01-01"},
    {"taxClassId": "K08", "saleContext": "ANY", "rateBp": 800, "validFrom": "2000-01-01", "validTo": "2022-12-31"},
    {"taxClassId": "K08", "saleContext": "ANY", "rateBp": 700, "validFrom": "2023-01-01", "validTo": "2023-12-31"},
    {"taxClassId": "K08", "saleContext": "ANY", "rateBp": 800, "validFrom": "2024-01-01"},
    {"taxClassId": "K14", "saleContext": "ANY", "rateBp": 1400, "validFrom": "2000-01-01", "validTo": "2022-12-31"},
    {"taxClassId": "K14", "saleContext": "ANY", "rateBp": 1300, "validFrom": "2023-01-01", "validTo": "2023-12-31"},
    {"taxClassId": "K14", "saleContext": "ANY", "rateBp": 1400, "validFrom": "2024-01-01"},
    {"taxClassId": "K17", "saleContext": "ANY", "rateBp": 1700, "validFrom": "2000-01-01", "validTo": "2022-12-31"},
    {"taxClassId": "K17", "saleContext": "ANY", "rateBp": 1600, "validFrom": "2023-01-01", "validTo": "2023-12-31"},
    {"taxClassId": "K17", "saleContext": "ANY", "rateBp": 1700, "validFrom": "2024-01-01"},
    # Klasse mit unterschiedlichem Satz vor Ort / Take-away (prüft TAX-002; Sätze sind Annahmen)
    {"taxClassId": "KVA", "saleContext": "DINE_IN", "rateBp": 300, "validFrom": "2000-01-01"},
    {"taxClassId": "KVA", "saleContext": "TAKEAWAY", "rateBp": 800, "validFrom": "2000-01-01"},
]
CLASS_LABEL = {"K03": "Klasse 3 %", "K08": "Klasse 8 %", "K14": "Klasse 14 %", "K17": "Klasse 17 %", "KVA": "Klasse vor Ort 3 % / Take-away 8 %"}
DATE = "2026-12-21"


def rate_of(cls, ctx, date):
    m = [r for r in RULES if r["taxClassId"] == cls and r["saleContext"] in (ctx, "ANY")
         and r["validFrom"] <= date and (r.get("validTo") is None or date <= r["validTo"])]
    spec = [r for r in m if r["saleContext"] == ctx]
    c = spec or m
    assert len(c) == 1, (cls, ctx, date)
    return c[0]["rateBp"]


# ---------------------------------------------------------------- unabhängige Rechnung
def rnd(num, den):
    """num/den kaufmännisch gerundet (halb von null weg)"""
    return int((Decimal(num) / Decimal(den)).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def allocate(total, weights):
    """Methode der größten Reste; bei gleichem Rest gewinnt der frühere Index; ohne Gewichte gleichmäßig"""
    if not weights:
        assert total == 0
        return []
    if sum(weights) == 0:
        weights = [1] * len(weights)
    s = sum(weights)
    sign = -1 if total < 0 else 1
    a = abs(total)
    base = [a * w // s for w in weights]
    rem = [a * w % s for w in weights]
    rest = a - sum(base)
    for i in sorted(range(len(weights)), key=lambda i: (-rem[i], i))[:rest]:
        base[i] += 1
    return [sign * b for b in base]


def discount_amount(gross, d):
    if not d or gross <= 0:
        return 0
    raw = rnd(gross * d["percentBp"], 10000) if "percentBp" in d else d["amount"]
    return min(raw, gross)


def lines_of(case):
    """abrechenbare Positionen: Brutto, Rabatt (Position + Anteil Bestellrabatt), Anteile je Klasse"""
    out = []
    for l in case["lines"]:
        gross = l["price"] * l["qty"]
        out.append({"id": l["id"], "before": gross, "ldisc": discount_amount(gross, l.get("discount")), "src": l})
    nets = [x["before"] - x["ldisc"] for x in out]
    subtotal = sum(nets)
    od = min(subtotal, discount_amount(subtotal, case.get("orderDiscount"))) if subtotal > 0 else 0
    for x, share in zip(out, allocate(od, nets)):
        x["disc"] = x["ldisc"] + share
        x["gross"] = x["before"] - x["disc"]
        menu = x["src"].get("menu")
        if menu and menu["split"] == "PROPORTIONAL":
            parts = allocate(x["gross"], [c["ref"] for c in menu["components"]])
            sh = {}
            for c, p in zip(menu["components"], parts):
                sh[c["taxClass"]] = sh.get(c["taxClass"], 0) + p
            x["shares"] = sh
        else:
            x["shares"] = {x["src"]["taxClass"]: x["gross"]}
    return out


def tax_split(gross, rate):
    tax = int((Decimal(gross) * Decimal(rate) / Decimal(10000 + rate)).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    return gross - tax, tax


def summary(amounts, mode):
    """amounts: Liste (gross, rate); PER_RATE = je Satz summieren, dann zerlegen"""
    rows = {}
    for g, r in amounts:
        row = rows.setdefault(r, {"rateBp": r, "grossCents": 0, "netCents": 0, "taxCents": 0})
        row["grossCents"] += g
        if mode == "PER_LINE":
            n, t = tax_split(g, r)
            row["netCents"] += n
            row["taxCents"] += t
    out = []
    for r in sorted(rows):
        row = rows[r]
        if mode == "PER_RATE":
            row["netCents"], row["taxCents"] = tax_split(row["grossCents"], r)
        out.append(row)
    return out


class Progress:
    def __init__(self):
        self.frac = {}    # id -> (num, den)
        self.gross = {}
        self.disc = {}
        self.shares = {}  # id -> {cls: cents}
        self.amount_mode = False
        self.amount_shares = {}


def fadd(a, b):
    from math import gcd
    n, d = a[0] * b[1] + b[0] * a[1], a[1] * b[1]
    g = gcd(n, d) or 1
    return (n // g, d // g)


def take_items(lines, pr, sel):
    """Teilbeleg aus Positionen: kumulative Rundung von Betrag und Rabatt, Klassen nach offenem Rest"""
    assert not pr.amount_mode
    res = []
    for s in sel:
        x = next(l for l in lines if l["id"] == s["id"])
        prev = pr.frac.get(x["id"], (0, 1))
        f = (s.get("num", 0), s.get("den", 1)) if "num" in s else (prev[1] - prev[0], prev[1])
        nxt = fadd(prev, f)
        assert nxt[0] <= nxt[1]
        full = nxt[0] == nxt[1]
        g = x["gross"] - pr.gross.get(x["id"], 0) if full else rnd(x["gross"] * nxt[0], nxt[1]) - rnd(x["gross"] * prev[0], prev[1])
        d = x["disc"] - pr.disc.get(x["id"], 0) if full else rnd(x["disc"] * nxt[0], nxt[1]) - rnd(x["disc"] * prev[0], prev[1])
        classes = list(x["shares"])
        done = pr.shares.get(x["id"], {})
        alloc = allocate(g, [max(0, x["shares"][c] - done.get(c, 0)) for c in classes])
        res.append({"id": x["id"], "f": f, "gross": g, "disc": d, "shares": dict(zip(classes, alloc))})
    for r in res:
        pr.frac[r["id"]] = fadd(pr.frac.get(r["id"], (0, 1)), r["f"])
        pr.gross[r["id"]] = pr.gross.get(r["id"], 0) + r["gross"]
        pr.disc[r["id"]] = pr.disc.get(r["id"], 0) + r["disc"]
        sh = pr.shares.setdefault(r["id"], {})
        for c, v in r["shares"].items():
            sh[c] = sh.get(c, 0) + v
    return [(c, v) for r in res for c, v in r["shares"].items()]


def remaining(lines, pr):
    rest = {}
    for x in lines:
        done = pr.shares.get(x["id"], {})
        for c, v in x["shares"].items():
            rest[c] = rest.get(c, 0) + v - done.get(c, 0)
    for c, v in pr.amount_shares.items():
        rest[c] = rest.get(c, 0) - v
    return rest


def take_amount(lines, pr, cents):
    rest = remaining(lines, pr)
    classes = list(rest)
    assert 0 < cents <= sum(rest.values())
    alloc = allocate(cents, [max(0, rest[c]) for c in classes])
    pr.amount_mode = True
    for c, v in zip(classes, alloc):
        pr.amount_shares[c] = pr.amount_shares.get(c, 0) + v
    return list(zip(classes, alloc))


def run(case):
    ctx = "TAKEAWAY" if case["serviceType"] == "TAKEAWAY" else "DINE_IN"
    date = case["serviceDate"]
    lines = lines_of(case)
    pr = Progress()
    queue = list(case.get("steps", [{"kind": "rest"}]))
    parts = []
    while queue:
        s = queue.pop(0)
        if s["kind"] == "equal":
            # gleichmäßige Teilung des dann offenen Rests in N Beträge
            open_ = sum(remaining(lines, pr).values())
            queue[:0] = [{"kind": "amount", "cents": a} for a in allocate(open_, [1] * s["persons"])]
            continue
        if s["kind"] == "rest":
            if pr.amount_mode:
                shares = take_amount(lines, pr, sum(remaining(lines, pr).values()))
            else:
                shares = take_items(lines, pr, [{"id": x["id"]} for x in lines if pr.frac.get(x["id"], (0, 1)) != (1, 1)])
        elif s["kind"] == "seat":
            shares = take_items(lines, pr, [{"id": x["id"]} for x in lines if x["src"].get("seat") == s["seat"]])
        elif s["kind"] == "items":
            shares = take_items(lines, pr, s["lines"])
        else:
            shares = take_amount(lines, pr, s["cents"])
        amounts = [(v, rate_of(c, ctx, date)) for c, v in shares if v != 0]
        rows = summary(amounts, case["rounding"])
        parts.append({"totalGrossCents": sum(v for v, _ in amounts), "taxSummary": rows})
    return parts


# ---------------------------------------------------------------- Fälle
cases = []


def add(cid, cat, title, lines, **kw):
    c = {"id": cid, "category": cat, "title": title, "serviceType": kw.pop("serviceType", "TABLE"),
         "serviceDate": kw.pop("serviceDate", DATE), "rounding": kw.pop("rounding", "PER_RATE"), "lines": lines}
    c.update(kw)
    cases.append(c)


def L(i, price, cls, qty=1, **kw):
    d = {"id": f"l{i}", "name": kw.pop("name", f"Artikel {i}"), "price": price, "qty": qty, "taxClass": cls}
    d.update(kw)
    return d


# A – einzelne Positionen je Satz, Rundungsgrenzen
for i, (p, c) in enumerate([(1850, "K03"), (103, "K03"), (1545, "K03"), (2400, "K17"), (117, "K17"), (650, "K08"), (1000, "K14"), (1, "K17"), (99999, "K17"), (5, "K03")], 1):
    add(f"A{i:02}", "Einzelposition", f"{p / 100:.2f} € in {CLASS_LABEL[c]}", [L(1, p, c)])
# B – mehrere Sätze auf einem Beleg
add("B01", "Mehrere Sätze", "Speise 3 % und Wein 17 %", [L(1, 1850, "K03", 2), L(2, 2400, "K17")])
add("B02", "Mehrere Sätze", "vier Sätze", [L(1, 1250, "K03"), L(2, 790, "K08"), L(3, 1500, "K14"), L(4, 3300, "K17")])
add("B03", "Mehrere Sätze", "viele kleine Beträge 17 %", [L(i, 333, "K17") for i in range(1, 7)])
add("B04", "Mehrere Sätze", "Menge 7 zu 2,85 €", [L(1, 285, "K17", 7), L(2, 450, "K03", 3)])
add("B05", "Mehrere Sätze", "großer Beleg (Gruppe)", [L(1, 3900, "K03", 24), L(2, 3600, "K17", 9), L(3, 350, "K03", 30)])
add("B06", "Mehrere Sätze", "0-€-Position (Wasser offert per Preis 0)", [L(1, 0, "K03"), L(2, 1850, "K03")])
# C – Rundungsverfahren
for i, mode in enumerate(["PER_RATE", "PER_LINE"], 1):
    add(f"C0{i}", "Rundungsverfahren", f"sechs Positionen 0,35 € zu 17 %, {mode}", [L(j, 35, "K17") for j in range(1, 7)], rounding=mode)
    add(f"C0{i + 2}", "Rundungsverfahren", f"drei Positionen 1,03 € zu 3 %, {mode}", [L(j, 103, "K03") for j in range(1, 4)], rounding=mode)
# D – Positionsrabatte
add("D01", "Positionsrabatt", "10 % auf Speise", [L(1, 1850, "K03", discount={"percentBp": 1000})])
add("D02", "Positionsrabatt", "15 % auf 3 × 4,50 €", [L(1, 450, "K17", 3, discount={"percentBp": 1500})])
add("D03", "Positionsrabatt", "2,00 € auf Wein", [L(1, 2400, "K17", discount={"amount": 200}), L(2, 1850, "K03")])
add("D04", "Positionsrabatt", "33,33 % auf 10,00 €", [L(1, 1000, "K14", discount={"percentBp": 3333})])
add("D05", "Positionsrabatt", "Betragsrabatt höher als Position wird begrenzt", [L(1, 300, "K03", discount={"amount": 500}), L(2, 700, "K17")])
add("D06", "Positionsrabatt", "Rabatt auf eine von zwei Klassen", [L(1, 1850, "K03", 2, discount={"percentBp": 2000}), L(2, 2400, "K17")])
# E – Bestellrabatt über mehrere Sätze (TAX-009)
add("E01", "Bestellrabatt", "10 % auf Speise und Wein", [L(1, 1850, "K03", 2), L(2, 2400, "K17")], orderDiscount={"percentBp": 1000})
add("E02", "Bestellrabatt", "5,00 € auf drei Sätze", [L(1, 3700, "K03"), L(2, 2160, "K17"), L(3, 900, "K14")], orderDiscount={"amount": 500})
add("E03", "Bestellrabatt", "1 Cent auf zwei Sätze", [L(1, 100, "K03"), L(2, 100, "K17")], orderDiscount={"amount": 1})
add("E04", "Bestellrabatt", "Positions- und Bestellrabatt zusammen", [L(1, 1850, "K03", 2, discount={"percentBp": 1000}), L(2, 2400, "K17")], orderDiscount={"amount": 300})
add("E05", "Bestellrabatt", "7 % auf vier Sätze", [L(1, 1250, "K03"), L(2, 790, "K08"), L(3, 1500, "K14"), L(4, 3300, "K17")], orderDiscount={"percentBp": 700})
add("E06", "Bestellrabatt", "Bestellrabatt höher als Summe wird begrenzt", [L(1, 500, "K03"), L(2, 500, "K17")], orderDiscount={"amount": 5000})
# F – offert
add("F01", "Offert", "Position offert (100 %)", [L(1, 850, "K17", discount={"percentBp": 10000}), L(2, 1850, "K03")])
add("F02", "Offert", "ganze Bestellung offert", [L(1, 850, "K17"), L(2, 1850, "K03")], orderDiscount={"percentBp": 10000})
# G – Menüs (TAX-005, DEC-063)
def menu(i, price, comps, split="PROPORTIONAL", cls="K03", qty=1):
    return L(i, price, cls, qty, name=f"Menü {i}", menu={"split": split, "components": [{"name": n, "taxClass": c, "ref": r} for n, c, r in comps]})
add("G01", "Menü", "Menü 45 € mit Wein, anteilig", [menu(1, 4500, [("Vorspeise", "K03", 1200), ("Hauptgang", "K03", 2800), ("Wein", "K17", 1000)])])
add("G02", "Menü", "Mittagsmenü 19,50 € mit Getränk", [menu(1, 1950, [("Hauptgang", "K03", 1850), ("Softdrink", "K03", 350), ("Kaffee", "K03", 280)])])
add("G03", "Menü", "Menü mit Bier, ungerade Gewichte", [menu(1, 1999, [("Burger", "K03", 1850), ("Bier", "K17", 450)])])
add("G04", "Menü", "2 Menüs mit Weinbegleitung", [menu(1, 8900, [("Vorspeise", "K03", 1600), ("Hauptgang", "K03", 3400), ("Dessert", "K03", 1100), ("Weinbegleitung", "K17", 3600)], qty=2)])
add("G05", "Menü", "Menü mit 10 % Rabatt", [dict(menu(1, 4500, [("Vorspeise", "K03", 1200), ("Hauptgang", "K03", 2800), ("Wein", "K17", 1000)]), discount={"percentBp": 1000})])
add("G06", "Menü", "Menü ganz zur Klasse des Menüs (Alternative)", [menu(1, 4500, [("Vorspeise", "K03", 1200), ("Wein", "K17", 1000)], split="MENU_TAX_CLASS")])
# H – vor Ort / Take-away (TAX-002)
add("H01", "Verkaufsart", "Klasse KVA vor Ort", [L(1, 1250, "KVA"), L(2, 450, "K17")])
add("H02", "Verkaufsart", "Klasse KVA Take-away", [L(1, 1250, "KVA"), L(2, 450, "K17")], serviceType="TAKEAWAY")
add("H03", "Verkaufsart", "Theke = vor Ort", [L(1, 1250, "KVA")], serviceType="COUNTER")
add("H04", "Verkaufsart", "Take-away mit Rabatt", [L(1, 1250, "KVA", 3)], serviceType="TAKEAWAY", orderDiscount={"percentBp": 1000})
# I – Satzwechsel zum Stichtag (TAX-010: Leistungsdatum entscheidet)
for i, d in enumerate(["2022-12-31", "2023-01-01", "2023-12-31", "2024-01-01"], 1):
    add(f"I0{i}", "Satzwechsel", f"Leistungsdatum {d}", [L(1, 1850, "K03"), L(2, 2400, "K17"), L(3, 790, "K08"), L(4, 1500, "K14")], serviceDate=d)
# J – Teilung (INV-003, Q-LEG-12)
base = [L(1, 1850, "K03", seat=1), L(2, 2400, "K17", seat=2), L(3, 333, "K03", 3), L(4, 450, "K17", seat=1)]
add("J01", "Teilung", "nach Sitzplatz 1, dann Rest", base, steps=[{"kind": "seat", "seat": 1}, {"kind": "rest"}])
add("J02", "Teilung", "nach Artikeln", base, steps=[{"kind": "items", "lines": [{"id": "l2"}, {"id": "l3", "num": 1, "den": 3}]}, {"kind": "rest"}])
add("J03", "Teilung", "Bruchteile 1/3, 1/6, 1/6, 1/3 einer Position", [L(1, 999, "K17", 3)],
    steps=[{"kind": "items", "lines": [{"id": "l1", "num": n, "den": d}]} for n, d in [(1, 3), (1, 6), (1, 6), (1, 3)]])
add("J04", "Teilung", "gleichmäßig auf 3 Personen", [L(1, 3333, "K03"), L(2, 2000, "K17"), L(3, 1001, "K14")], steps=[{"kind": "equal", "persons": 3}])
add("J05", "Teilung", "gleichmäßig auf 7 Personen", base, steps=[{"kind": "equal", "persons": 7}])
add("J06", "Teilung", "frei gewählter Betrag 20,00 €, dann Rest", [L(1, 3333, "K03"), L(2, 2000, "K17"), L(3, 1001, "K14")], steps=[{"kind": "amount", "cents": 2000}, {"kind": "rest"}])
add("J07", "Teilung", "Artikel, dann Rest gleichmäßig auf 2", [L(1, 3333, "K03"), L(2, 2000, "K17"), L(3, 1001, "K14")],
    steps=[{"kind": "items", "lines": [{"id": "l2"}]}, {"kind": "equal", "persons": 2}])
add("J08", "Teilung", "Teilung mit Bestellrabatt", base, orderDiscount={"percentBp": 1000}, steps=[{"kind": "seat", "seat": 1}, {"kind": "equal", "persons": 2}])
add("J09", "Teilung", "Menü mit Wein, halbiert", [menu(1, 4500, [("Vorspeise", "K03", 1200), ("Hauptgang", "K03", 2800), ("Wein", "K17", 1000)])],
    steps=[{"kind": "items", "lines": [{"id": "l1", "num": 1, "den": 2}]}, {"kind": "rest"}])
add("J10", "Teilung", "gleichmäßig auf 3, Take-away mit KVA", [L(1, 1250, "KVA", 2), L(2, 450, "K17")], serviceType="TAKEAWAY", steps=[{"kind": "equal", "persons": 3}])

for c in cases:
    c["expected"] = {"parts": run(c)}
assert len(cases) >= 50, len(cases)

catalog = {"version": 1, "generatedBy": "scripts/tax-catalog/generate.py", "rules": RULES, "cases": cases}
JSON_OUT.parent.mkdir(parents=True, exist_ok=True)
JSON_OUT.write_text(json.dumps(catalog, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- lesbare Fassung
def eur(c):
    s = f"{abs(c) / 100:,.2f}".replace(",", " ").replace(".", ",")
    return ("−" if c < 0 else "") + s


def describe_line(l):
    t = f"{l['qty']} × {l['name']} à {eur(l['price'])} € ({CLASS_LABEL[l['taxClass']]})"
    if l.get("seat"):
        t += f", Platz {l['seat']}"
    d = l.get("discount")
    if d:
        t += f", Rabatt {d['percentBp'] / 100:g} %" if "percentBp" in d else f", Rabatt {eur(d['amount'])} €"
    m = l.get("menu")
    if m:
        how = "anteilig nach Einzelpreisen" if m["split"] == "PROPORTIONAL" else "ganz zur Menüklasse"
        t += f"; Bestandteile {', '.join(f'{x['name']} {eur(x['ref'])} € ({CLASS_LABEL[x['taxClass']]})' for x in m['components'])}; Aufteilung {how}"
    return t


def describe_step(s):
    k = s["kind"]
    if k == "rest":
        return "Rest"
    if k == "seat":
        return f"Platz {s['seat']}"
    if k == "equal":
        return f"gleichmäßig auf {s['persons']}"
    if k == "amount":
        return f"Betrag {eur(s['cents'])} €"
    return "Artikel " + ", ".join(f"{x['id']}" + (f" ({x['num']}/{x['den']})" if "num" in x else "") for x in s["lines"])


out = ["# Steuer-Testkatalog (TAX-011, TST-041)", "",
       "Stand: erzeugt von `scripts/tax-catalog/generate.py` · Status: **zur Prüfung durch den Fiduciaire**", "",
       "Der Katalog prüft die **Rechenregeln** der Kasse: Zerlegung Brutto → Netto/Steuer, Rundung je Beleg und",
       "Satz (DEC-063; zum Vergleich auch je Position), Rabatte je Satz (TAX-009), Menüs mit mehreren Sätzen",
       "(TAX-005, anteilig nach Einzelpreisen), vor Ort und Take-away (TAX-002), Satzwechsel nach Leistungsdatum",
       "(TAX-010) und Teilung von Rechnungen (INV-003). Jeder Fall läuft in der CI; Abweichungen stoppen den Build.", "",
       "Annahmen (bitte bestätigen oder korrigieren):", "",
       "- Bruttopreise sind führend; Steuer = Brutto × Satz / (100 % + Satz), kaufmännisch auf den Cent gerundet.",
       "- Die Sätze 3/8/14/17 % und der befristete Wechsel (Beispiel: 2023 mit 7/13/16 %) dienen nur der Prüfung.",
       "  Die Zuordnung der Artikel zu den Klassen ist offen (Q-LEG-03).",
       "- Klasse „KVA“ hat zur Prüfung der Verkaufsart vor Ort 3 % und Take-away 8 % (Annahme).",
       "- Rabatte werden anteilig nach Beträgen auf die Positionen verteilt (größte Reste, 1-Cent-Reste an den",
       "  größten Rest; bei Gleichstand die frühere Position).",
       "- Teilung nach Betrag: Der Betrag wird anteilig nach den offenen Beträgen je Satz aufgeteilt (Q-LEG-12).", "",
       "Geldbeträge in Euro. Je Teilbeleg: Satz, Brutto, Netto, Steuer.", ""]
cat = None
for c in cases:
    if c["category"] != cat:
        cat = c["category"]
        out += [f"## {cat}", ""]
    st = {"TABLE": "vor Ort", "COUNTER": "Theke (vor Ort)", "TAKEAWAY": "Take-away"}[c["serviceType"]]
    out.append(f"### {c['id']} – {c['title']}")
    out.append("")
    out.append(f"{st}, Leistungsdatum {c['serviceDate']}, Rundung {'je Beleg und Satz' if c['rounding'] == 'PER_RATE' else 'je Position'}.")
    out.append("")
    for l in c["lines"]:
        out.append(f"- {l['id']}: {describe_line(l)}")
    if c.get("orderDiscount"):
        d = c["orderDiscount"]
        out.append(f"- Bestellrabatt: {d['percentBp'] / 100:g} %" if "percentBp" in d else f"- Bestellrabatt: {eur(d['amount'])} €")
    if c.get("steps"):
        out.append(f"- Teilung: {' → '.join(describe_step(s) for s in c['steps'])}")
    out += ["", "| Teilbeleg | Satz | Brutto | Netto | Steuer |", "|---|---|---|---|---|"]
    for i, p in enumerate(c["expected"]["parts"], 1):
        for r in p["taxSummary"]:
            out.append(f"| {i} | {r['rateBp'] / 100:g} % | {eur(r['grossCents'])} | {eur(r['netCents'])} | {eur(r['taxCents'])} |")
        out.append(f"| {i} | **Summe** | **{eur(p['totalGrossCents'])}** | | |")
    out += ["", f"Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……", ""]
out += ["## Freigabe", "", "| Rolle | Name | Datum | Ergebnis |", "|---|---|---|---|", "| Fiduciaire | | | |", "| Betreiber | | | |", ""]
MD_OUT.write_text("\n".join(out), encoding="utf-8")
print(f"{len(cases)} Fälle → {JSON_OUT.relative_to(ROOT)}, {MD_OUT.relative_to(ROOT)}")
