# SafeWatch — Kaggle training (S4.3b)

The host PC has no GPU, so the PPE detector trains on Kaggle. **This folder holds code only.**
The data contains real students, so it never enters the repo (it's public) and is uploaded to Kaggle
only as a **private** dataset.

## 1. Build the dataset (local, outside the repo)
```
python scripts/kaggle/build_dataset.py \
  --take2-zip "datasets take 2 annotate vid 4-Uploaded on 11-01-26 at 8-41 am- Job 2.coco.zip" \
  --out C:/SafeWatchData/kaggle/safewatch-ppe-v1
```
Produces `C:/SafeWatchData/kaggle/safewatch-ppe-v1.zip` (~295 MB): 362 train / 59 val images,
9 classes (8 PPE + `person`), validation = the whole `dji_0378` clip. `manifest.json` lists every
file with its source clip and split.

## 2. Upload as a PRIVATE dataset (ask the user first: gate G11)
**Web:** kaggle.com → Datasets → New Dataset → upload the zip → title `safewatch-ppe-v1` →
visibility **Private** → Create.

**CLI** (`pip install kaggle`, token in `~/.kaggle/`): put a `dataset-metadata.json` next to the
built folder:
```json
{"title": "safewatch-ppe-v1", "id": "<kaggle-username>/safewatch-ppe-v1", "licenses": [{"name": "other"}]}
```
then `kaggle datasets create -p C:/SafeWatchData/kaggle/safewatch-ppe-v1` (private is the default;
**never** pass `--public`).

**As done on 2026-11-09:** the CLI is installed at `C:/SafeWatchData/kvenv` (`pip install kaggle six`;
version 2.2.5 needs `six`). It mangles absolute `C:/` paths, so `cd C:/SafeWatchData/kaggle` first
and pass relative folders (`-p upload_v1`, `-p kernel_v1`). The kernel metadata
(`kernel_v1/kernel-metadata.json`) sets `is_private`, GPU and internet, plus the dataset as a source.
`kaggle kernels push -p kernel_v1` starts a run.

## 3. Run the notebook
Upload `train_ppe.ipynb` as a new **private** notebook. Settings: Accelerator **GPU**, Internet
**On**, Add Input → `safewatch-ppe-v1`. Then **Save Version → Save & Run All (Commit)**. 150
epochs at `imgsz=1280` with patience 40 (estimate: a few GPU hours; check the log).

The notebook was smoke-tested locally on 2026-11-09 (1 epoch, yolo26n, CPU): every cell ran, and
validation printed all 9 classes and wrote `output/{best.pt,last.pt,metrics.json,...}`.

## 4. Bring the model home
Download `output/best.pt` → `server/AIserver/models/ppe.pt` (gitignored). Paste `metrics.json`'s
per-class P/R/mAP50 into `docs/PROGRESS.md`. **Before AIserver can use it**, S4.2 must switch
`ppe_detector.CLASSES` to the same 9 names (order: `manifest.json["classes"]`).
