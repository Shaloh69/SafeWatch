#!/usr/bin/env python3
"""
SafeWatch — bootstrap PPE model training.

SAFEWATCH_MODEL_TRAINING.md A2 step 2: "Train a bootstrap model on the
merged, presence-only set -- its only job is finding and roughly classifying
PPE items, not being the production model." Trains on
scripts/bootstrap/merged_bootstrap/ (built by merge_bootstrap_dataset.py),
not scripts/dataset/merged/ (the production dataset) -- these are
deliberately separate, differently-sized (thousands of public images vs. a
few hundred hand-labeled ones), differently-taxonomied (5 presence classes
vs. 10 proper/improper classes) datasets.

Verify (A2 step 2): mAP against a held-out slice of the merged public data --
this script's own model.val() call on the test split IS that check, run
automatically at the end of training, not a separate manual step to remember.

Prerequisites:
  pip install ultralytics>=8.3.0

Usage:
  python scripts/bootstrap/train_bootstrap.py
  python scripts/bootstrap/train_bootstrap.py --epochs 50 --batch 16 --device cpu
"""

import argparse
from pathlib import Path
from ultralytics import YOLO

BOOTSTRAP_DIR = Path(__file__).parent                      # scripts/bootstrap/
SCRIPTS_DIR   = BOOTSTRAP_DIR.parent                        # scripts/
PROJECT_DIR   = SCRIPTS_DIR.parent                          # SafeWatch/
DATA_YAML     = BOOTSTRAP_DIR / "merged_bootstrap" / "data.yaml"
RUNS_DIR      = PROJECT_DIR / "runs" / "train"


def parse_args():
    p = argparse.ArgumentParser(description="Train a presence-only bootstrap PPE model")
    p.add_argument("--epochs",   type=int, default=60,   help="Fewer than the production run's default (100) -- a larger, more diverse public dataset needs less to converge on presence-only detection, and this model's whole job is to be a pre-labeling aid, not the final word (default: 60)")
    p.add_argument("--batch",    type=int, default=16)
    p.add_argument("--imgsz",    type=int, default=640)
    p.add_argument("--device",   type=str, default="0")
    p.add_argument("--workers",  type=int, default=4)
    p.add_argument("--patience", type=int, default=15,   help="Shorter than the production run's 30 -- same reasoning as --epochs")
    p.add_argument("--resume",   action="store_true")
    p.add_argument("--name",     type=str, default="safewatch_ppe_bootstrap")
    return p.parse_args()


def main():
    args = parse_args()

    if not DATA_YAML.exists():
        print(f"ERROR: data.yaml not found at {DATA_YAML}")
        print("Run this first:  python scripts/bootstrap/merge_bootstrap_dataset.py --sh17 <path> [--roboflow-siabar <path>]")
        return

    print("=" * 60)
    print("SafeWatch PPE — Bootstrap Model Training (presence-only)")
    print("=" * 60)
    print(f"  Data:    {DATA_YAML}")
    print(f"  Epochs:  {args.epochs}")
    print(f"  Batch:   {args.batch}")
    print(f"  Device:  {args.device}")
    print(f"  Run:     {RUNS_DIR / args.name}")
    print("=" * 60)

    # Ultralytics' resume mechanism needs the model instantiated FROM the
    # checkpoint itself (it carries the trainer state -- optimizer, epoch
    # counter -- not just weights); loading the base pretrained model and
    # passing resume=True alone does not actually resume. Only take this
    # path when --resume was explicitly passed AND a checkpoint exists --
    # a normal fresh run must still start from the pretrained base.
    last_checkpoint = RUNS_DIR / args.name / "weights" / "last.pt"
    if args.resume and last_checkpoint.exists():
        print(f"  Resuming from: {last_checkpoint}")
        model = YOLO(str(last_checkpoint))
    else:
        model = YOLO("yolo26m.pt")

    model.train(
        data=str(DATA_YAML),
        epochs=args.epochs,
        batch=args.batch,
        imgsz=args.imgsz,
        device=args.device,
        workers=args.workers,
        patience=args.patience,
        project=str(RUNS_DIR),
        name=args.name,
        resume=args.resume,

        # Lighter augmentation than the production script -- the bootstrap
        # set is already diverse (multiple public sources, thousands of
        # images from varied real-world settings) in a way the tiny 321-image
        # production set isn't, so it needs less synthetic variation to avoid
        # overfitting.
        augment=True,
        hsv_h=0.015,
        hsv_s=0.7,
        hsv_v=0.4,
        degrees=5.0,
        translate=0.1,
        scale=0.5,
        flipud=0.0,
        fliplr=0.5,
        mosaic=1.0,
        mixup=0.0,

        optimizer="MuSGD",
        lr0=0.01,
        lrf=0.01,
        momentum=0.937,
        weight_decay=0.0005,
        warmup_epochs=3.0,

        plots=True,
        save=True,
        save_period=10,
        verbose=True,
    )

    print("\n" + "=" * 60)
    print("Verify (A2 step 2): mAP on held-out public-data test split")
    print("=" * 60)
    metrics = model.val(data=str(DATA_YAML), split="test")
    print(f"\n  mAP50:    {metrics.box.map50:.4f}")
    print(f"  mAP50-95: {metrics.box.map:.4f}")

    best_weights = RUNS_DIR / args.name / "weights" / "best.pt"
    print(f"\nBootstrap training complete. Weights: {best_weights}")
    print("Use this checkpoint to pre-label your own captured footage (A2 step 3) --")
    print("point the labeling tool's model config (Part B) at this .pt file.")


if __name__ == "__main__":
    main()
