from datetime import datetime, timezone
from uuid import uuid4
import numpy as np
from PIL import Image
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from pipeline.prepare import DATA, CACHE, write_json, read_json
from pipeline.science import NAMES, LABELS, COLORS
from .store import raster, paint, point, emit

REPORTS = DATA / "reports"


def history(key):
    return [read_json(p) for p in sorted((REPORTS / key).glob("*.json"), reverse=True)]


def fmt(v):
    return "N/A" if v is None else f"{v:.3f}"


def generate(m, t):
    key = m["key"]
    folder = REPORTS / key
    folder.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    rid = now.strftime("%Y%m%d%H%M%S") + "-" + uuid4().hex[:10]
    dates = [a["time"][:10] for a in m["dates"]]
    entry = dict(
        id=rid,
        created=now.isoformat(),
        focus=dates[t],
        region=key,
        version=m["version"],
    )
    pdf = Canvas(str(folder / (rid + ".pdf")), pagesize=(595, 842))
    pdf.setTitle("Orbital Agri Intelligence | " + m["name"])
    navy = "#0c2332"
    teal = "#08795f"

    def txt(x, y, value, size=10, bold=False, color=navy):
        pdf.setFillColor(HexColor(color))
        pdf.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        pdf.drawString(x, 842 - y, str(value))

    def header(page, title):
        pdf.setFillColor(HexColor(navy))
        pdf.rect(0, 750, 595, 92, fill=1, stroke=0)
        txt(
            36,
            32,
            "ORBITAL    /    AGRI INTELLIGENCE                                  FIELD REPORT     0"
            + str(page),
            10,
            True,
            "#60e0c1",
        )
        txt(36, 69, title, 22, True, "#ffffff")
        txt(
            36,
            816,
            f"Sentinel-2 L2A    /    {key}    /    {m['version']}    /    Generated {now:%Y-%m-%d %H:%M} UTC",
            8,
        )

    def picture(image, x):
        pdf.drawImage(image, x, 468, 248, 213, preserveAspectRatio=True, anchor="c")

    header(1, m["name"] + "   /   Crop condition")
    txt(
        36,
        118,
        f"Focus {dates[t]}     |     {m['gap']} days between acquisitions     |     {m['quality']}",
        11,
        True,
    )
    txt(
        36,
        138,
        f"{m['area']:,.1f} ha eligible on both dates out of {m['total']:,.1f} ha in the study window.",
    )
    picture(str(CACHE / key / f"rgb{t}.jpg"), 36)
    base = Image.open(CACHE / key / "rgb1.jpg").convert("RGBA")
    layer = Image.fromarray(paint(raster(key, "stress"), "stress"))
    base = Image.alpha_composite(
        base.point(lambda p: p * 0.55).convert("RGB").convert("RGBA"), layer
    )
    picture(ImageReader(base.convert("RGB")), 311)
    txt(36, 393, "True color   /   " + dates[t], 10, True)
    txt(311, 393, "Paired anomaly screen   /   " + dates[1], 10, True)
    for j in range(4):
        x = 36 + j * 131
        txt(x, 428, LABELS[j], 10, True)
        txt(x, 448, f"{m['ha'][j]:,.1f} ha", 12, True)
        pdf.setFillColor(HexColor(COLORS[j]))
        pdf.rect(x, 427, 116, 4, stroke=0, fill=1)
    txt(36, 483, "Mean indices and comparable change", 14, True, teal)
    xs = [36, 128, 238, 348, 450]
    for x, name in zip(xs, ["Index", *dates, "Paired delta", "Decline (ha)"]):
        txt(x, 511, name, 10, True)
    for j, name in enumerate(NAMES):
        for x, v in zip(
            xs,
            [
                name,
                *[fmt(d["means"][name]) for d in m["dates"]],
                fmt(m["change"][name]["mean"]),
                m["change"][name]["down"],
            ],
        ):
            txt(x, 535 + 21 * j, v)
    txt(
        36,
        671,
        "Date means use all eligible pixels for each date. Paired changes use only common coverage.",
        10,
    )
    txt(
        36,
        689,
        "Decline indicates a drop over 0.05 index units, or an increase over 0.05 for MSI.",
        10,
    )
    txt(36, 724, "Quality and interpretation", 13, True, teal)
    txt(
        36,
        745,
        (
            "ESA WorldCover 2021 crop mask applied."
            if m["cover"]
            else "Vegetation proxy only. No cropland map available."
        ),
    )
    txt(
        36,
        762,
        f"{m['counts'][4]:,} pixels excluded. Only SCL vegetation outside cloud and shadow buffers is scored.",
    )
    txt(
        36,
        779,
        "Field checks are essential. Crop stage and harvesting can produce similar spectral changes.",
    )
    pdf.showPage()
    header(2, "Spectral evidence and scouting priorities")
    txt(36, 125, "Inspection queue", 15, True, teal)
    txt(
        36,
        148,
        "Highest scores from separate grid blocks. Coordinates are pixel centers in WGS84.",
    )
    for j, item in enumerate(m["points"][:5]):
        p = point(m, item["lat"], item["lon"])
        txt(
            36,
            177 + j * 31,
            f"{j+1}     {p['lat']:.5f}, {p['lon']:.5f}     {p['label']}   {item['score']:.1f}/100     NDRE change {fmt(p['delta']['NDRE'])}",
            11,
            True,
        )
    if not m["points"]:
        txt(
            36,
            180,
            "No eligible alerts. Check paired coverage before interpreting this result.",
        )
    txt(36, 347, "Surface reflectance at the first priority pixel", 14, True, teal)
    if m["points"]:
        p = point(m, m["points"][0]["lat"], m["points"][0]["lon"])
        for j, d in enumerate(p["dates"]):
            pdf.setStrokeColor(HexColor([navy, teal][j]))
            txt(36 + j * 150, 371, dates[j], 10, True, [navy, teal][j])
            for k, v in enumerate(d["values"]):
                pdf.setLineWidth(5)
                x = 56 + k * 51 + j * 8
                pdf.line(x, 360, x, 360 + v * 100)
                if j == 0:
                    txt(x - 5, 498, m["bands"][k], 9)
        txt(
            36,
            520,
            "Bars show measured band reflectance on a 0 to 1 scale. Left is earlier, right is later.",
        )
        txt(
            36,
            538,
            f"Leading contribution signal (normalized)   {max(p['evidence'],key=p['evidence'].get)}. Both samples passed SCL 4.",
        )
    txt(36, 570, "Interpretation and follow-up", 14, True, teal)
    for j, line in enumerate(
        [
            "The score weighs NDVI and NDRE losses 25% each, NDMI loss 20%, NIR loss, SWIR rise and",
            "reference deficit 10% each. Mild starts at 15, moderate at 35 and severe at 60 out of 100.",
            "Check irrigation, growth stage and recent harvest records. Scout flagged and nearby stable plots.",
            "Verify suspected stress on the ground before considering any treatment.",
            "NASA EMIT is supplementary and excluded from scoring. "
            + (
                "A local granule is indexed."
                if emit(key)["available"]
                else "No local spectrum."
            ),
            "Scene identifiers",
            *[d["id"] for d in m["dates"]],
        ]
    ):
        txt(36, 595 + j * 23, line, 10, j == 5)
    pdf.save()
    write_json(folder / (rid + ".json"), entry)
    return entry
