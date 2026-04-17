#!/usr/bin/env python3
"""
SafeWatch PPE Detection — YOLO26m Training Script
Trains a YOLO26 medium model on the merged PPE dataset.

Prerequisites:
  pip install ultralytics>=8.3.0

Usage:
  python scripts/yoloTraining/train.py
  python scripts/yoloTraining/train.py --epochs 200 --batch 8 --device cpu
"""

import argparse
from pathlib import Path
from ultralytics import YOLO

# scripts/yoloTraining/train.py
TRAINING_DIR = Path(__file__).parent          # scripts/yoloTraining/
SCRIPTS_DIR  = TRAINING_DIR.parent            # scripts/
PROJECT_DIR  = SCRIPTS_DIR.parent             # SafeWatch/
DATA_YAML    = SCRIPTS_DIR / "dataset" / "merged" / "data.yaml"
RUNS_DIR     = PROJECT_DIR / "runs" / "train"


def parse_args():
    p = argparse.ArgumentParser(description="Train YOLO26m on SafeWatch PPE dataset")
    p.add_argument("--epochs",   type=int,   default=100,          help="Number of training epochs (default: 100)")
    p.add_argument("--batch",    type=int,   default=16,           help="Batch size (default: 16, use 8 for low VRAM)")
    p.add_argument("--imgsz",    type=int,   default=640,          help="Input image size (default: 640)")
    p.add_argument("--device",   type=str,   default="0",          help="Device: 0=GPU, cpu=CPU (default: 0)")
    p.add_argument("--workers",  type=int,   default=4,            help="Dataloader workers (default: 4)")
    p.add_argument("--patience", type=int,   default=30,           help="Early stopping patience (default: 30)")
    p.add_argument("--resume",   action="store_true",              help="Resume from last checkpoint")
    p.add_argument("--name",     type=str,   default="safewatch_ppe_yolo26m", help="Run name")
    return p.parse_args()


def main():
    args = parse_args()

    if not DATA_YAML.exists():
        print(f"ERROR: data.yaml not found at {DATA_YAML}")
        print("Run this first:  python scripts/prepare_dataset.py")
        return

    print("=" * 60)
    print("SafeWatch PPE — YOLO26m Training")
    print("=" * 60)
    print(f"  Data:    {DATA_YAML}")
    print(f"  Epochs:  {args.epochs}")
    print(f"  Batch:   {args.batch}")
    print(f"  Img size:{args.imgsz}")
    print(f"  Device:  {args.device}")
    print(f"  Run:     {RUNS_DIR / args.name}")
    print("=" * 60)

    # Load pretrained YOLO26 medium model
    model = YOLO("yolo26m.pt")

    # Train
    results = model.train(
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

        # Augmentation — tuned for small PPE dataset (321 imgs)
        augment=True,
        hsv_h=0.015,
        hsv_s=0.7,
        hsv_v=0.4,
        degrees=10.0,
        translate=0.1,
        scale=0.5,
        flipud=0.0,
        fliplr=0.5,
        mosaic=1.0,
        mixup=0.1,

        # Optimizer
        optimizer="MuSGD",   # YOLO26's native MuSGD optimizer
        lr0=0.01,
        lrf=0.01,
        momentum=0.937,
        weight_decay=0.0005,
        warmup_epochs=3.0,

        # Logging
        plots=True,
        save=True,
        save_period=10,      # Save checkpoint every 10 epochs
        verbose=True,
    )

    # Validate on test set
    print("\n" + "=" * 60)
    print("Running final evaluation on test set...")
    print("=" * 60)
    model.val(data=str(DATA_YAML), split="test")

    best_weights = RUNS_DIR / args.name / "weights" / "best.pt"
    print(f"\nTraining complete. Best model: {best_weights}")


if __name__ == "__main__":
    main()
