"""SafeWatch PPE model: training + evaluation report for the prototype defence (2026-11-26).

Reads ONLY files outside the repo (the Kaggle run-1 output, the field evaluations, the CPU benchmark, the
production statistics exported read-only) and writes the PDF next to them. No person appears in the report:
training-batch mosaics and evaluation frames are deliberately left out (P1).

  python scripts/report/defense_report.py            -> D:/SafeWatchData/defense/SafeWatch-PPE-Model-Report.pdf
"""
from __future__ import annotations

import csv
import json
import os
from datetime import date

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.enums import TA_CENTER  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # noqa: E402
from reportlab.lib.units import mm  # noqa: E402
from reportlab.platypus import (Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table,  # noqa: E402
                                TableStyle)

RUN = "C:/SafeWatchData/kaggle/run1"
DATASET = "C:/SafeWatchData/kaggle/safewatch-ppe-v1"
EVAL = "D:/SafeWatchData/eval"
BENCH = "D:/SafeWatchData/bench"
BOOT = os.path.join(os.path.dirname(__file__), "..", "..", "runs", "train", "safewatch_ppe_bootstrap")
OUT = "D:/SafeWatchData/defense"
CH = os.path.join(OUT, "charts")
os.makedirs(CH, exist_ok=True)

RED = "#D7263D"; NAVY = "#1B2A41"; TEAL = "#1B998B"; AMBER = "#F4A259"; GREY = "#8A94A6"; LIGHT = "#EEF1F5"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 9, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.titleweight": "bold", "axes.titlesize": 10, "figure.dpi": 100, "savefig.dpi": 200,
                     "axes.grid": True, "grid.alpha": 0.25})

CLASSES = ["eyeshield_proper", "eyeshield_improper", "upper_ppe_proper", "upper_ppe_improper", "lower_ppe_proper",
           "lower_ppe_improper", "steel_toe_proper", "steel_toe_improper", "person"]
NICE = {"eyeshield_proper": "Eye shield - proper", "eyeshield_improper": "Eye shield - improper / none",
        "upper_ppe_proper": "Coverall top - proper", "upper_ppe_improper": "Coverall top - improper / none",
        "lower_ppe_proper": "Coverall bottom - proper", "lower_ppe_improper": "Coverall bottom - improper / none",
        "steel_toe_proper": "Steel-toe shoes - proper", "steel_toe_improper": "Steel-toe - improper (other shoes)",
        "person": "Person"}
SHORT = {"eyeshield_proper": "Eye P", "eyeshield_improper": "Eye I", "upper_ppe_proper": "Top P",
         "upper_ppe_improper": "Top I", "lower_ppe_proper": "Bottom P", "lower_ppe_improper": "Bottom I",
         "steel_toe_proper": "Shoe P", "steel_toe_improper": "Shoe I", "person": "Person"}
# from the final validation table of the run log (best.pt on the val split): images containing the class
VAL_IMAGES = {"eyeshield_proper": 18, "eyeshield_improper": 38, "upper_ppe_proper": 28, "upper_ppe_improper": 46,
              "lower_ppe_proper": 37, "lower_ppe_improper": 15, "steel_toe_proper": 6, "steel_toe_improper": 40,
              "person": 58}


def jload(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


metrics = jload(f"{RUN}/output/metrics.json")
manifest = jload(f"{DATASET}/manifest.json")
prod = jload(f"{OUT}/prod_stats.json")
field = jload(f"{EVAL}/0081pt1/scores_r27.json")
field_old = jload(f"{EVAL}/0081pt1/scores.json")
bench = {k: jload(f"{BENCH}/eng_{k}.json") for k in ("pytorch", "openvino")}
region = jload(f"{EVAL}/0084_region/summary.json")
rows = list(csv.DictReader(open(f"{RUN}/output/results.csv", encoding="utf-8")))
rows = [{k.strip(): float(v) for k, v in r.items()} for r in rows]
ep = [r["epoch"] for r in rows]
best = max(rows, key=lambda r: r["metrics/mAP50-95(B)"] * 0.9 + r["metrics/mAP50(B)"] * 0.1)  # Ultralytics fitness
BEST_EP = 64   # the run log: "Best results observed at epoch 64, best model saved as best.pt"


def save(fig, name):
    p = os.path.join(CH, name)
    fig.tight_layout()
    fig.savefig(p, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    return p


# ---------------------------------------------------------------- charts
def chart_dataset():
    tr, va = manifest["boxes"]["train"], manifest["boxes"]["val"]
    fig, ax = plt.subplots(figsize=(7.2, 3.4))
    x = range(len(CLASSES))
    ax.bar([i - 0.2 for i in x], [tr[c] for c in CLASSES], 0.4, label=f"train ({manifest['images']['train']} images)", color=NAVY)
    ax.bar([i + 0.2 for i in x], [va[c] for c in CLASSES], 0.4, label=f"validation ({manifest['images']['val']} images)", color=RED)
    for i, c in enumerate(CLASSES):
        ax.text(i - 0.2, tr[c] + 12, tr[c], ha="center", fontsize=7)
        ax.text(i + 0.2, va[c] + 12, va[c], ha="center", fontsize=7)
    ax.set_xticks(list(x)); ax.set_xticklabels([SHORT[c] for c in CLASSES])
    ax.set_ylabel("labelled boxes"); ax.set_title("Labelled boxes per class (P = proper, I = improper / missing)")
    ax.legend(frameon=False)
    return save(fig, "dataset_boxes.png")


def chart_sources():
    import collections
    c = collections.Counter((f["split"], f["clip"]) for f in manifest["files"])
    labels = [f"{clip}\n({split})" for (split, clip) in sorted(c, key=lambda k: -c[k])]
    vals = [c[k] for k in sorted(c, key=lambda k: -c[k])]
    cols = [RED if "val" in l else NAVY for l in labels]
    fig, ax = plt.subplots(figsize=(7.2, 2.6))
    ax.barh(labels[::-1], vals[::-1], color=cols[::-1])
    for i, v in enumerate(vals[::-1]):
        ax.text(v + 2, i, v, va="center", fontsize=8)
    ax.set_xlabel("images"); ax.set_title("Images per source video clip (split by clip: no clip is in both sets)")
    return save(fig, "dataset_clips.png")


def chart_losses():
    fig, axes = plt.subplots(1, 3, figsize=(7.4, 2.6))
    for ax, k, t in zip(axes, ("box_loss", "cls_loss", "dfl_loss"), ("Box loss", "Class loss", "DFL loss")):
        ax.plot(ep, [r[f"train/{k}"] for r in rows], color=NAVY, label="train")
        ax.plot(ep, [r[f"val/{k}"] for r in rows], color=RED, label="validation")
        ax.axvline(BEST_EP, color=GREY, ls="--", lw=0.8)
        ax.set_title(t); ax.set_xlabel("epoch")
    axes[0].legend(frameon=False, fontsize=7)
    return save(fig, "train_losses.png")


def chart_metrics():
    fig, axes = plt.subplots(1, 2, figsize=(7.4, 2.8))
    a = axes[0]
    a.plot(ep, [r["metrics/precision(B)"] for r in rows], color=NAVY, label="precision")
    a.plot(ep, [r["metrics/recall(B)"] for r in rows], color=TEAL, label="recall")
    a.axvline(BEST_EP, color=GREY, ls="--", lw=0.8); a.set_ylim(0, 1); a.set_xlabel("epoch"); a.set_title("Precision and recall (validation)")
    a.legend(frameon=False, fontsize=7)
    b = axes[1]
    b.plot(ep, [r["metrics/mAP50(B)"] for r in rows], color=RED, label="mAP@0.5")
    b.plot(ep, [r["metrics/mAP50-95(B)"] for r in rows], color=AMBER, label="mAP@0.5:0.95")
    b.axvline(BEST_EP, color=GREY, ls="--", lw=0.8)
    b.annotate(f"best epoch {BEST_EP}", (BEST_EP, 0.05), fontsize=7, color=GREY, ha="center")
    b.set_ylim(0, 1); b.set_xlabel("epoch"); b.set_title("mean Average Precision (validation)")
    b.legend(frameon=False, fontsize=7)
    return save(fig, "train_metrics.png")


def chart_lr():
    fig, ax = plt.subplots(figsize=(3.6, 2.3))
    ax.plot(ep, [r["lr/pg0"] for r in rows], color=NAVY)
    ax.set_title("Learning rate (warm-up, cosine decay)"); ax.set_xlabel("epoch")
    return save(fig, "train_lr.png")


def chart_per_class():
    pc = metrics["per_class"]
    fig, ax = plt.subplots(figsize=(7.4, 3.3))
    x = list(range(len(CLASSES)))
    for off, key, col, lab in ((-0.3, "P", NAVY, "precision"), (-0.1, "R", TEAL, "recall"),
                               (0.1, "mAP50", RED, "mAP@0.5"), (0.3, "mAP50-95", AMBER, "mAP@0.5:0.95")):
        ax.bar([i + off for i in x], [pc[c][key] for c in CLASSES], 0.2, color=col, label=lab)
    ax.set_xticks(x); ax.set_xticklabels([SHORT[c] for c in CLASSES]); ax.set_ylim(0, 1.05)
    ax.axhline(metrics["mAP50"], color=RED, ls=":", lw=0.9)
    ax.text(-0.45, metrics["mAP50"] + 0.015, f"overall mAP@0.5 = {metrics['mAP50']:.3f}", ha="left", fontsize=7, color=RED)
    ax.set_title("Accuracy of each class on the validation set (best.pt)")
    ax.legend(frameon=False, ncol=4, fontsize=7, loc="lower center", bbox_to_anchor=(0.5, -0.32))
    return save(fig, "per_class.png")


def chart_category():
    pc = metrics["per_class"]
    cats = [("Eye shield", "eyeshield"), ("Coverall top", "upper_ppe"), ("Coverall bottom", "lower_ppe"), ("Steel-toe", "steel_toe")]
    fig, ax = plt.subplots(figsize=(7.4, 2.5))
    x = range(len(cats))
    ax.bar([i - 0.18 for i in x], [pc[f"{k}_proper"]["mAP50"] for _, k in cats], 0.36, color=TEAL, label="proper (worn correctly)")
    ax.bar([i + 0.18 for i in x], [pc[f"{k}_improper"]["mAP50"] for _, k in cats], 0.36, color=RED, label="improper / missing")
    for i, (_, k) in enumerate(cats):
        ax.text(i - 0.18, pc[f"{k}_proper"]["mAP50"] + 0.02, f"{pc[f'{k}_proper']['mAP50']:.2f}", ha="center", fontsize=7)
        ax.text(i + 0.18, pc[f"{k}_improper"]["mAP50"] + 0.02, f"{pc[f'{k}_improper']['mAP50']:.2f}", ha="center", fontsize=7)
    ax.set_xticks(list(x)); ax.set_xticklabels([c for c, _ in cats]); ax.set_ylim(0, 1.1); ax.set_ylabel("mAP@0.5")
    ax.set_title("mAP@0.5 per PPE item, proper vs improper")
    ax.legend(frameon=False, fontsize=7, ncol=2, loc="lower center", bbox_to_anchor=(0.5, -0.3))
    return save(fig, "per_category.png")


def chart_field():
    items = [("Eye shield", "eyeshield"), ("Coverall top", "upper_ppe"), ("Coverall bottom", "lower_ppe"), ("Steel-toe", "steel_toe")]
    it = field["items"]
    fig, ax = plt.subplots(figsize=(7.4, 2.7))
    x = range(len(items))
    vp = [it[k]["violation_precision"] for _, k in items]
    vr = [it[k]["violation_recall"] for _, k in items]
    pr = [it[k]["proper_recall"] if it[k]["proper_recall"] is not None else 0 for _, k in items]
    ax.bar([i - 0.25 for i in x], vp, 0.25, color=NAVY, label="violation precision")
    ax.bar([i for i in x], vr, 0.25, color=RED, label="violation recall")
    ax.bar([i + 0.25 for i in x], pr, 0.25, color=TEAL, label="proper recall")
    for i, (_, k) in enumerate(items):
        if it[k]["proper_recall"] is None:
            ax.text(i + 0.25, 0.03, "n/a", ha="center", fontsize=6, color=GREY)
    for i, v in enumerate(vp):
        ax.text(i - 0.25, v + 0.02, f"{v:.2f}", ha="center", fontsize=6.5)
    ax.set_xticks(list(x)); ax.set_xticklabels([c for c, _ in items]); ax.set_ylim(0, 1.15)
    ax.set_title("Walk-by verdicts vs hand labels on unseen footage (17 people, 13 frames)")
    ax.legend(frameon=False, fontsize=7, ncol=3, loc="lower center", bbox_to_anchor=(0.5, -0.33))
    return save(fig, "field_eval.png")


def chart_bench():
    fig, axes = plt.subplots(1, 2, figsize=(7.2, 2.4))
    names = ["PyTorch", "OpenVINO"]
    s = [bench["pytorch"]["s_per_frame_analyze"], bench["openvino"]["s_per_frame_analyze"]]
    axes[0].bar(names, s, color=[GREY, TEAL])
    for i, v in enumerate(s):
        axes[0].text(i, v + 0.05, f"{v:.2f} s", ha="center", fontsize=8)
    axes[0].set_title("CPU time per analysed frame"); axes[0].set_ylabel("seconds")
    m = [bench["pytorch"]["peak_rss_mb"], bench["openvino"]["peak_rss_mb"]]
    axes[1].bar(names, m, color=[GREY, TEAL])
    for i, v in enumerate(m):
        axes[1].text(i, v + 20, f"{v} MB", ha="center", fontsize=8)
    axes[1].set_title("Peak memory"); axes[1].set_ylabel("MB")
    return save(fig, "bench.png")


def chart_prod():
    fig, axes = plt.subplots(1, 2, figsize=(7.4, 2.8))
    st = prod["events_status"]
    lab = {"NON_COMPLIANT": "Lacking PPE", "UNKNOWN": "Undetermined", "COMPLIANT": "Full PPE"}
    col = {"NON_COMPLIANT": RED, "UNKNOWN": GREY, "COMPLIANT": TEAL}
    ks = [k for k in ("NON_COMPLIANT", "UNKNOWN", "COMPLIANT") if k in st]
    axes[0].pie([st[k] for k in ks], labels=[f"{lab[k]}\n{st[k]}" for k in ks], colors=[col[k] for k in ks],
                startangle=90, wedgeprops={"width": 0.45, "edgecolor": "white"}, textprops={"fontsize": 7.5})
    axes[0].set_title(f"Verdicts of {prod['events_total']} walk-bys")
    v = prod["violations"]
    axes[1].barh(list(v)[::-1], list(v.values())[::-1], color=RED)
    for i, n in enumerate(list(v.values())[::-1]):
        axes[1].text(n + 8, i, n, va="center", fontsize=7.5)
    axes[1].set_title("Walk-bys flagged per item"); axes[1].set_xlabel("walk-bys")
    return save(fig, "prod.png")


def chart_boot():
    br = list(csv.DictReader(open(os.path.join(BOOT, "results.csv"), encoding="utf-8")))
    br = [{k.strip(): float(v) for k, v in r.items()} for r in br]
    fig, ax = plt.subplots(figsize=(7.2, 2.3))
    ax.plot([r["epoch"] for r in br], [r["metrics/mAP50(B)"] for r in br], color=RED, label="mAP@0.5")
    ax.plot([r["epoch"] for r in br], [r["metrics/mAP50-95(B)"] for r in br], color=AMBER, label="mAP@0.5:0.95")
    ax.set_ylim(0, 1); ax.set_xlabel("epoch"); ax.set_title("Bootstrap model on the public PPE set (presence only, 640 px)")
    ax.legend(frameon=False, fontsize=7)
    return save(fig, "bootstrap.png"), len(br), max(r["metrics/mAP50(B)"] for r in br)


# ---------------------------------------------------------------- document
ss = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=ss["Heading1"], fontName="Helvetica-Bold", fontSize=16, textColor=colors.HexColor(NAVY), spaceBefore=4, spaceAfter=8)
H2 = ParagraphStyle("H2", parent=ss["Heading2"], fontName="Helvetica-Bold", fontSize=11.5, textColor=colors.HexColor(RED), spaceBefore=8, spaceAfter=4)
BODY = ParagraphStyle("B", parent=ss["BodyText"], fontName="Helvetica", fontSize=9.4, leading=13.2, spaceAfter=5)
SMALL = ParagraphStyle("S", parent=BODY, fontSize=7.8, leading=10, textColor=colors.HexColor("#4A5568"))
CAP = ParagraphStyle("C", parent=SMALL, alignment=TA_CENTER, spaceBefore=2, spaceAfter=8)
CELL = ParagraphStyle("cell", parent=BODY, fontSize=8, leading=10, spaceAfter=0)
CELLB = ParagraphStyle("cellb", parent=CELL, fontName="Helvetica-Bold")
CELLH = ParagraphStyle("cellh", parent=CELLB, textColor=colors.white)
W = A4[0] - 36 * mm


def P(t, s=BODY):
    return Paragraph(t, s)


def img(path, width=W, caption=None):
    from PIL import Image as PI
    w, h = PI.open(path).size
    out = [Image(path, width=width, height=width * h / w)]
    if caption:
        out.append(P(caption, CAP))
    return KeepTogether(out)


def table(data, widths, header=True, zebra=True, align_right_from=1):
    data = [[c if isinstance(c, Paragraph) else P(str(c), CELLH if (header and i == 0) else CELL) for c in row] for i, row in enumerate(data)]
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    st = [("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#D5DAE1")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
          ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]
    if header:
        st += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(NAVY)), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white)]
    if zebra:
        for r in range(1, len(data)):
            if r % 2 == 0:
                st.append(("BACKGROUND", (0, r), (-1, r), colors.HexColor(LIGHT)))
    t.setStyle(TableStyle(st))
    return t


def stat_tiles(items):
    cells = [[P(f'<font size="16" color="{RED}"><b>{v}</b></font><br/><font size="7.5" color="#4A5568">{k}</font>', CELL) for k, v in items]]
    t = Table(cells, colWidths=[W / len(items)] * len(items))
    t.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.4, colors.HexColor("#D5DAE1")),
                           ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D5DAE1")),
                           ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(LIGHT)),
                           ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7)]))
    return t


def on_page(c, doc):
    c.saveState()
    c.setFont("Helvetica", 7.5); c.setFillColor(colors.HexColor(GREY))
    c.drawString(18 * mm, 10 * mm, "SafeWatch - PPE detection model: training and evaluation")
    c.drawRightString(A4[0] - 18 * mm, 10 * mm, f"page {doc.page}")
    c.setStrokeColor(colors.HexColor(RED)); c.setLineWidth(1.2); c.line(18 * mm, A4[1] - 12 * mm, A4[0] - 18 * mm, A4[1] - 12 * mm)
    c.restoreState()


def build():
    ch = {"ds": chart_dataset(), "src": chart_sources(), "loss": chart_losses(), "met": chart_metrics(), "lr": chart_lr(),
          "pc": chart_per_class(), "cat": chart_category(), "field": chart_field(), "bench": chart_bench(), "prod": chart_prod()}
    boot_png, boot_epochs, boot_best = chart_boot()
    pc = metrics["per_class"]
    allp, allr = 0.857, 0.839   # the "all" row of the run log's final validation table
    fps_prod = prod["processing_s"] / prod["frames_analysed"]
    speedup = bench["pytorch"]["s_per_frame_analyze"] / bench["openvino"]["s_per_frame_analyze"]
    s = []

    # ---- cover
    s += [Spacer(1, 40 * mm), P('<font size="30" color="%s"><b>SafeWatch</b></font>' % RED, ParagraphStyle("t", parent=BODY, leading=36)),
          P('<font size="17" color="%s"><b>PPE Detection Model<br/>Training and Evaluation Report</b></font>' % NAVY, ParagraphStyle("t2", parent=BODY, leading=23)),
          Spacer(1, 6 * mm),
          P("Camera-based attendance and PPE compliance monitoring for a workshop classroom. This report collects every "
            "training graph, the accuracy of each class, the evaluation on unseen footage, the CPU deployment benchmark "
            "and the results of the running prototype, for the prototype defence."),
          Spacer(1, 10 * mm),
          stat_tiles([("mAP@0.5 (all classes)", f"{metrics['mAP50']:.3f}"), ("mAP@0.5:0.95", f"{metrics['mAP50-95']:.3f}"),
                      ("precision / recall", f"{allp:.2f} / {allr:.2f}"), ("classes", "9")]),
          Spacer(1, 4 * mm),
          stat_tiles([("training images", f"{manifest['images']['train']} + {manifest['images']['val']} val"),
                      ("labelled boxes", f"{sum(manifest['boxes']['train'].values()) + sum(manifest['boxes']['val'].values()):,}"),
                      ("walk-bys processed live", f"{prod['events_total']:,}"), ("CPU speed-up (OpenVINO)", f"{speedup:.1f}x")]),
          Spacer(1, 30 * mm),
          P(f"Model: YOLO26m, 1280 px input, Ultralytics {metrics['ultralytics']} &nbsp;|&nbsp; trained on Kaggle (Tesla T4) &nbsp;|&nbsp; "
            f"deployed on CPU with OpenVINO &nbsp;|&nbsp; report generated {date.today():%B %d, %Y}", SMALL),
          P("Privacy: the dataset and the live system contain students, many of them minors. No photo of a person is "
            "reproduced in this report; only aggregate numbers and plots.", SMALL),
          PageBreak()]

    # ---- 1 overview
    s += [P("1. What the model does", H1),
          P("SafeWatch records the classroom entrance during a class window, then processes the finished recordings "
            "offline (there is no GPU on the host PC). Every student who walks past the camera becomes one <b>walk-by</b>: "
            "a short clip with per-frame boxes, an identity (a named student or <i>Unknown</i>) and a PPE verdict. "
            "This report covers the <b>PPE detector</b>, the part that was trained for this project. Face recognition "
            "uses a pretrained InsightFace model (section 8)."),
          P("The detector finds people and, for each of the four required PPE items, whether it is worn <b>properly</b> "
            "or is <b>improper / missing</b>. Each item therefore has two classes, plus the <i>person</i> class used to "
            "assign items to the right student:"),
          table([["Class", "Meaning", "PPE item"]] + [[c, NICE[c], ("Eye shield" if "eye" in c else "Coverall (upper)" if "upper" in c
                 else "Coverall (lower)" if "lower" in c else "Steel-toe shoes" if "steel" in c else "-")] for c in CLASSES],
                [48 * mm, 80 * mm, W - 128 * mm]),
          Spacer(1, 3 * mm),
          P("Pipeline per recording: motion detection keeps only the moving stretches, frames are analysed at 5 per second, "
            "SORT tracking follows each person, items are assigned to the person box that contains them, and the "
            "walk-by's verdict is decided per item over all of that person's frames (section 7)."),
          PageBreak()]

    # ---- 2 dataset
    tr, va = manifest["boxes"]["train"], manifest["boxes"]["val"]
    s += [P("2. Dataset", H1),
          P(f"<b>{manifest['images']['train'] + manifest['images']['val']} images</b> from video recorded in the workshop "
            f"(datasets 1-3 and the hand-annotated 'take 2' video), relabelled into the 9-class taxonomy with "
            f"<font face='Courier'>scripts/kaggle/build_dataset.py</font>. The split is <b>by video clip</b>, so frames of one clip "
            f"never appear in both training and validation (frames of the same clip are near-duplicates; a random split "
            f"would inflate the scores). Validation is clip <b>{', '.join(manifest['val_clips'])}</b>."),
          img(ch["ds"], caption="Figure 1. Labelled boxes per class in the training and validation sets."),
          img(ch["src"], width=W * 0.95, caption="Figure 2. Images per source clip (red = validation)."),
          table([["Class", "Train boxes", "Val boxes", "Val images"]] +
                [[NICE[c], tr[c], va[c], VAL_IMAGES[c]] for c in CLASSES] +
                [["Total", sum(tr.values()), sum(va.values()), manifest["images"]["val"]]],
                [80 * mm, 30 * mm, 30 * mm, W - 140 * mm]),
          P(f"Left out of this run: {', '.join(f'{k} ({v})' for k, v in manifest['left_out'].items())} boxes (head and face "
            "classes are handled by the face model, not the PPE detector).", SMALL),
          P("<b>Imbalance to note:</b> steel-toe shoes have 122 proper vs 816 improper training boxes (6.7 : 1), and only "
            "10 proper boxes in validation. This is the main weakness found later (sections 4 and 6).", BODY),
          PageBreak()]

    # ---- 3 training setup
    args = {}
    for line in open(f"{RUN}/output/args.yaml", encoding="utf-8"):
        if ":" in line:
            k, v = line.split(":", 1); args[k.strip()] = v.strip()
    s += [P("3. Training setup", H1),
          table([["Setting", "Value", "Why"],
                 ["Architecture", "YOLO26m (21.8 M parameters, 74.8 GFLOPs)", "medium size: accurate on small items, still runs on CPU"],
                 ["Pretrained weights", "COCO (Ultralytics yolo26m.pt)", "transfer learning from a general detector"],
                 ["Input size", f"{args.get('imgsz')} px", "eye shields and shoes are small at 1080p"],
                 ["Epochs", f"{args.get('epochs')} max, early stop patience {args.get('patience')}", "stops when validation stops improving"],
                 ["Stopped at", f"epoch 104 (best epoch {BEST_EP})", "no improvement for 40 epochs"],
                 ["Batch size", args.get("batch"), "fits the 16 GB T4 at 1280 px"],
                 ["Optimizer / LR", f"{args.get('optimizer')} (lr0 {args.get('lr0')}), cosine schedule", "Ultralytics default choice"],
                 ["Augmentation", f"mosaic {args.get('mosaic')} (off last {args.get('close_mosaic')} epochs), flip {args.get('fliplr')}, "
                                  f"scale {args.get('scale')}, translate {args.get('translate')}, rotate {args.get('degrees')} deg, HSV", "varied pose, size, light"],
                 ["Mixed precision", args.get("amp"), "faster training"],
                 ["Hardware / time", "Kaggle, NVIDIA Tesla T4 16 GB; 1.95 h", "no local GPU"],
                 ["Framework", f"Ultralytics {metrics['ultralytics']}, PyTorch 2.11, CUDA 13", "pinned to match the host"]],
                [34 * mm, 62 * mm, W - 96 * mm]),
          Spacer(1, 4 * mm),
          img(ch["lr"], width=W * 0.55, caption="Figure 3. Learning rate per epoch."),
          PageBreak()]

    # ---- 4 training curves
    s += [P("4. Training graphs", H1),
          P("All curves are per epoch on the Kaggle run. The dashed line marks epoch 64, the checkpoint kept as "
            "<font face='Courier'>best.pt</font> (Ultralytics' fitness = 0.9 x mAP@0.5:0.95 + 0.1 x mAP@0.5)."),
          img(ch["loss"], caption="Figure 4. Training and validation losses. Box = localisation, class = classification, "
                                  "DFL = distribution focal loss (box-edge refinement)."),
          img(ch["met"], caption="Figure 5. Validation precision, recall and mAP per epoch."),
          P(f"mAP@0.5 rises from {rows[0]['metrics/mAP50(B)']:.2f} after the first epoch to about 0.90 and plateaus from about "
            "epoch 30. From there the validation losses stay flat while the training losses keep falling: further training would "
            "only memorise the training clips, so early stopping ended the run at epoch 104 and kept the epoch-64 weights."),
          PageBreak(),
          P("Ultralytics summary plot", H2),
          img(f"{RUN}/runs/ppe_v1/results.png", caption="Figure 6. The original Ultralytics results.png of the run (raw and smoothed)."),
          PageBreak()]

    # ---- 5 per-class accuracy
    s += [P("5. Accuracy of each class", H1),
          P("Validation of <font face='Courier'>best.pt</font> on the held-out clip (59 images, 404 objects). Precision = share of "
            "the model's boxes that were right; recall = share of the real objects that were found; mAP@0.5 = average precision "
            "with a box counted as correct at 50 % overlap; mAP@0.5:0.95 = the stricter average over overlaps 50-95 %."),
          table([["Class", "Images", "Objects", "Precision", "Recall", "mAP@0.5", "mAP@0.5:0.95"]] +
                [[NICE[c], VAL_IMAGES[c], va[c], f"{pc[c]['P']:.3f}", f"{pc[c]['R']:.3f}", f"{pc[c]['mAP50']:.3f}", f"{pc[c]['mAP50-95']:.3f}"] for c in CLASSES] +
                [[P("<b>All classes</b>", CELL), 59, sum(va.values()), f"{allp:.3f}", f"{allr:.3f}", f"{metrics['mAP50']:.3f}", f"{metrics['mAP50-95']:.3f}"]],
                [62 * mm, 15 * mm, 16 * mm, 18 * mm, 16 * mm, 18 * mm, W - 145 * mm]),
          Spacer(1, 3 * mm),
          img(ch["pc"], caption="Figure 7. Precision, recall, mAP@0.5 and mAP@0.5:0.95 of every class."),
          img(ch["cat"], caption="Figure 8. mAP@0.5 per PPE item, proper vs improper."),
          P("<b>Reading the table.</b> The coverall classes and <i>person</i> are strong (mAP@0.5 0.93-0.98). Eye shields are "
            "small, so their boxes are less precise (mAP@0.5:0.95 about 0.36-0.38) although they are found well. The weakest "
            "class is <b>steel-toe</b>: proper shoes have recall 0.66 (a third missed) and improper shoes the lowest mAP@0.5 "
            "(0.78), consistent with the 6.7 : 1 imbalance in the training data."),
          PageBreak()]

    # ---- curves + confusion
    V = f"{RUN}/runs/ppe_v1_val"
    s += [P("5.1 Precision-recall and F1 curves", H2),
          img(f"{V}/BoxPR_curve.png", width=W * 0.92, caption="Figure 9. Precision-recall curve per class (area = average precision)."),
          img(f"{V}/BoxF1_curve.png", width=W * 0.92, caption="Figure 10. F1 vs confidence threshold per class; the peak shows the best confidence for that class."),
          PageBreak(),
          img(f"{V}/BoxP_curve.png", width=W * 0.92, caption="Figure 11. Precision vs confidence threshold."),
          img(f"{V}/BoxR_curve.png", width=W * 0.92, caption="Figure 12. Recall vs confidence threshold."),
          PageBreak(),
          P("5.2 Confusion matrices", H2),
          P("Rows/columns are predicted vs true class; <i>background</i> means a missed object (true object, no prediction) or a "
            "false alarm (prediction on nothing). The normalised matrix shows, for each true class, where its objects went."),
          img(f"{V}/confusion_matrix_normalized.png", width=W * 0.9, caption="Figure 13. Normalised confusion matrix (best.pt, validation)."),
          PageBreak(),
          img(f"{V}/confusion_matrix.png", width=W * 0.9, caption="Figure 14. Confusion matrix in object counts."),
          P("Most errors are <b>misses against background</b> rather than proper/improper swaps: the model rarely mistakes a "
            "proper item for an improper one of the same kind, it more often fails to see a small item at all. That is "
            "why the walk-by logic (section 7) aggregates many frames instead of trusting one."),
          PageBreak()]

    # ---- 6 field evaluation
    it, ito = field["items"], field_old["items"]
    s += [P("6. Evaluation on unseen footage", H1),
          P("The validation clip was filmed in the same room as the training clips, so its scores are optimistic. The model was "
            "therefore also run on footage it never saw: clip 0081 (part 1, 0-175 s) was processed exactly as the live system does "
            f"(5 fps, tracking, per-walk-by verdict) and compared with hand labels for {field['persons_labelled']} people on "
            f"{field['frames_labelled']} frames."),
          table([["PPE item", "True violations", "True proper", "Violation precision", "Violation recall", "Proper recall", "Coverage"]] +
                [[n, it[k]["n_true_violations"], it[k]["n_true_proper"], f"{it[k]['violation_precision']:.3f}", f"{it[k]['violation_recall']:.3f}",
                  "n/a" if it[k]["proper_recall"] is None else f"{it[k]['proper_recall']:.3f}", f"{it[k]['coverage']:.3f}"]
                 for n, k in (("Eye shield", "eyeshield"), ("Coverall top", "upper_ppe"), ("Coverall bottom", "lower_ppe"), ("Steel-toe", "steel_toe"))],
                [30 * mm, 22 * mm, 20 * mm, 27 * mm, 25 * mm, 23 * mm, W - 147 * mm]),
          Spacer(1, 3 * mm),
          img(ch["field"], caption="Figure 15. Field results per PPE item (labels as corrected under ruling R-27)."),
          P(f"People detected: {field['persons_labelled']} labelled, {field['missed_people']} missed, {field['false_person_boxes']} false person box. "
            "Eye shield and both coverall parts reach violation precision 1.00 (no student wrongly flagged) with recall 0.80-1.00. "
            "<b>Steel-toe is the exception:</b> after re-checking the labels (ruling R-27: the coverall wearers in this clip do wear "
            f"safety boots), steel-toe violation precision drops from {ito['steel_toe']['violation_precision']:.2f} to "
            f"{it['steel_toe']['violation_precision']:.3f} ({it['steel_toe']['fp']} false alarms of {it['steel_toe']['tp'] + it['steel_toe']['fp']}) and proper "
            f"recall is {it['steel_toe']['proper_recall']:.3f}. The cause is the training imbalance, and the fix (run 2 with about 500 more "
            "proper steel-toe boxes) is planned in section 10."),
          P(f"<b>Entrance region.</b> On clip 0084 the entrance-region filter dropped {len(region['outside_region'])} tracks of people who "
            "stayed outside the doorway, so only real walk-bys are recorded.", BODY),
          P("Note: 17 people is a small test; the numbers show the direction, not a final accuracy.", SMALL),
          PageBreak()]

    # ---- 6b deployment benchmark
    s += [P("6.1 CPU deployment benchmark", H2),
          P(f"The host PC has no GPU. The trained weights were exported to <b>OpenVINO</b> (Intel's CPU runtime) and benchmarked "
            f"against PyTorch on the same {bench['openvino']['frames']} frames: <b>{bench['pytorch']['s_per_frame_analyze']:.2f} s to "
            f"{bench['openvino']['s_per_frame_analyze']:.2f} s per analysed frame ({speedup:.1f}x faster)</b>, with practically the same "
            f"detections ({sum(map(len, bench['pytorch']['dets']))} boxes with PyTorch vs {sum(map(len, bench['openvino']['dets']))} with OpenVINO "
            "over the same frames; matching boxes differ in confidence by about 0.01)."),
          img(ch["bench"], caption="Figure 16. PyTorch vs OpenVINO on CPU (full analysis per frame: PPE detector + face model)."),
          table([["Runtime", "Frames", "s / frame", "Peak memory", "PyTorch loaded"]] +
                [[k.capitalize() if k == "pytorch" else "OpenVINO", b["frames"], f"{b['s_per_frame_analyze']:.3f}", f"{b['peak_rss_mb']} MB",
                  "yes" if b["torch_loaded"] else "no"] for k, b in bench.items()],
                [40 * mm, 25 * mm, 30 * mm, 35 * mm, W - 130 * mm]),
          PageBreak()]

    # ---- 7 decision logic
    s += [P("7. From frames to a walk-by verdict", H1),
          P("A student walking past is visible for roughly 1-3 seconds, often blurred or turned away, so one frame is never "
            "trusted. The live system turns many frame-level detections into one verdict per student:"),
          table([["Step", "Rule", "Setting"],
                 ["Motion", "only stretches where the picture changes are decoded", "5 fps scan, 25 grey levels, 0.2 % of frame"],
                 ["Analysis", "PPE detector + face detector on each frame of a motion stretch", "5 frames per second"],
                 ["Detection", "a box counts if its confidence passes the threshold", "confidence 0.5 (all classes)"],
                 ["Tracking", "SORT tracker links a person across frames", "lost after 0.7 s; walk-by needs 3+ frames"],
                 ["Item to person", "an item belongs to the person box holding half or more of it", "geometric rule"],
                 ["Per frame", "if the same item is seen proper and improper, improper wins for that frame", "-"],
                 ["Per walk-by (per item)", "<b>violation if seen improper on 3+ frames AND more often than proper</b> "
                                            "(majority rule, adopted 2026-11-19); otherwise proper if seen proper; otherwise undetermined", "PPE_VIOLATION_MIN_FRAMES = 3"],
                 ["Overall", "any violation = Lacking PPE; all four proper = Full PPE; otherwise Undetermined", "never 'compliant' by default"],
                 ["No face, no record", "a walker without one usable face is not recorded", "face 50 px+, sharpness 40, yaw under 45 deg"]],
                [30 * mm, 92 * mm, W - 122 * mm]),
          Spacer(1, 3 * mm),
          P("<b>Why the majority rule.</b> Under the earlier rule an item was flagged after 3 bad frames even when it was seen "
            "correctly much more often (example: steel-toe seen proper on 24 frames and improper on 11 was flagged). The saved "
            "box data of all 593 walk-bys at that time was re-scored: replaying the old rule reproduced every stored verdict "
            "exactly (so the data is faithful), and 48 verdicts changed, every one only removing a wrongly flagged item."),
          P("8. Face recognition", H1),
          P("Identity uses the pretrained <b>InsightFace buffalo_l</b> model (face detection + 512-dimension embeddings); it was not "
            "retrained. Every new face starts as <i>Unknown</i> and is named by a teacher from a preview image; after that the "
            "student is recognised by cosine distance to their stored samples (match at distance 0.40 or less, 'possible match' up to 0.55). "
            "These thresholds are still the defaults and have <b>not yet been calibrated</b> on the deployment camera (section 10)."),
          PageBreak()]

    # ---- 9 production
    hrs = prod["footage_hours_done"]
    s += [P("9. Results of the running prototype", H1),
          P(f"From {prod['period'][0]} to {prod['period'][1]} the prototype ran on the school server PC with two cameras "
            f"(an EMEET webcam and a DJI Osmo Pocket 3) and two CPU workers (split by camera, then one shared job queue from 2026-11-19)."),
          stat_tiles([("hours of footage processed", f"{hrs}"), ("frames analysed", f"{prod['frames_analysed']:,}"),
                      ("walk-bys recorded", f"{prod['events_total']:,}"), ("avg CPU s / frame", f"{fps_prod:.2f}")]),
          Spacer(1, 4 * mm),
          img(ch["prod"], caption="Figure 17. Verdict distribution and the PPE items flagged most often (live data, aggregate only)."),
          table([["Measure", "Value"],
                 ["Walk-bys by camera", ", ".join(f"{k}: {v}" for k, v in prod["events_camera"].items())],
                 ["Recognised students / Unknown", f"{prod['events_known']} / {prod['events_unknown']} walk-bys"],
                 ["Students named by teachers", f"{prod['students_named']} (with {prod['face_samples']} face samples)"],
                 ["Attendance rows from the camera", prod["attendance_camera"]],
                 ["Unknown faces", ", ".join(f"{k} {v}" for k, v in prod["unknowns"].items())],
                 ["Recording segments processed / skipped", f"{prod['jobs']['done']:,} / {prod['jobs']['skipped']} (backlog skipped by the owner)"]],
                [60 * mm, W - 60 * mm]),
          Spacer(1, 3 * mm),
          P("<b>Interpretation.</b> The eye shield is by far the most flagged item and very few walk-bys reach 'Full PPE'. Part of this "
            "is real (students without eye protection), part is the camera: during testing the cameras filmed the whole room from a "
            "far corner, where eye shields are a few pixels wide and often read as missing. Moving the cameras to the door "
            "(2-3 m, head height) is the first action in section 10."),
          PageBreak()]

    # ---- 10 limitations
    s += [P("10. Limitations and next steps", H1),
          table([["Limitation", "Evidence", "Next step"],
                 ["Optimistic validation", "val = one clip from the training room", "hold out a whole new clip in run 2"],
                 ["Steel-toe imbalance", "122 proper vs 816 improper boxes; field precision 0.444", "run 2 with ~500 proper boxes (plan S4.6)"],
                 ["Small eye shields", "mAP@0.5:0.95 about 0.37; most-flagged item live", "cameras at the door, 2-3 m, head height"],
                 ["Thresholds not calibrated", "confidence 0.5, face distance 0.40 are defaults", "calibrate on footage from the final camera position"],
                 ["Small field test", "17 people on 13 frames", "label a larger walk-through set"],
                 ["CPU throughput", f"{fps_prod:.2f} s per frame on average", "OpenVINO done; fewer frames per walk-by if needed"]],
                [38 * mm, 66 * mm, W - 104 * mm]),
          Spacer(1, 6 * mm),
          P("Appendix A. Bootstrap model", H2),
          P(f"Before the project data was labelled, a bootstrap model was trained on a public PPE dataset (helmet, vest, suit, "
            f"boots, eye shield; presence only, 640 px) to help pre-label frames. It ran {boot_epochs} epochs and reached mAP@0.5 "
            f"{boot_best:.3f}. It is not used in production (wrong classes, and the dataset licence is non-commercial)."),
          img(boot_png, caption="Figure 18. Bootstrap model validation mAP per epoch."),
          P("Appendix B. Reproducibility", H2),
          P("Dataset builder <font face='Courier'>scripts/kaggle/build_dataset.py</font>; training notebook "
            "<font face='Courier'>scripts/kaggle/train_ppe.ipynb</font> (private Kaggle dataset and notebook); taxonomy "
            "<font face='Courier'>server/AIserver/app/models/ppe_taxonomy.json</font>; field scoring "
            "<font face='Courier'>server/AIserver/scripts/eval_video.py</font> and <font face='Courier'>score_labels.py</font>; this report "
            "<font face='Courier'>scripts/report/defense_report.py</font>. Production numbers were read with read-only queries.", BODY)]

    path = os.path.join(OUT, "SafeWatch-PPE-Model-Report.pdf")
    doc = SimpleDocTemplate(path, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=17 * mm, bottomMargin=16 * mm,
                            title="SafeWatch PPE Model - Training and Evaluation", author="SafeWatch")
    doc.build(s, onFirstPage=on_page, onLaterPages=on_page)
    print(path)


if __name__ == "__main__":
    build()
