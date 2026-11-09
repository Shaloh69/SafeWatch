#!/usr/bin/env python3
"""
SafeWatch — PPE labeling tool.

SAFEWATCH_MODEL_TRAINING.md Part B. Single-purpose desktop tool: open a
folder of images, draw/correct PPE bounding boxes, assign the
proper/improper class via a single keypress, save standard YOLO .txt labels
the existing training pipeline can consume directly.

The one hard rule (B0.1): if a saved annotation already exists for an image,
load it -- NEVER re-run inference over existing human-corrected work. Manual
re-run (Ctrl+R) is the only path that replaces an existing annotation, and it
warns before doing so.

Model is optional (B0.3): with no --model configured, every image opens
blank for fully manual labeling. Tool-building and bootstrap-model-training
were explicitly meant to proceed in parallel, not block each other.

Tkinter (built-in, B3) -- simplest PyInstaller packaging path, no extra
dependency weight for what's fundamentally a box-drawing tool, not a design
concern that outweighs "the daily-use .exe needs to run with zero Python on
the machine that does the labeling."

Uncertain flagging (B0.6): YOLO .txt has no native field for this, so
uncertain state lives in a companion `<stem>.uncertain.json` sidecar next to
each label file -- `{"image_uncertain": bool, "box_indices": [...]}`.
The .txt itself still contains every box (nothing is silently dropped from
disk); it's the training-set-building step's job to skip whatever this
sidecar marks as excluded, not this tool's.

False positives (SAFEWATCH_DETECTION_RELIABILITY.md Fix 4): a separate
action from delete, bound to `false_positive_key` (default 'f'). Deleting a
wrong box silently discards the information that THIS specific thing, in
THIS specific spot, was wrongly flagged -- marking it false-positive instead
keeps the box (drawn with an "X" marker + dotted outline) and persists its
geometry + whatever class it was wrongly guessed/labeled as into the SAME
uncertain.json sidecar, under a `false_positives` list. These boxes are
never written to the .txt as a real training label (they're not a real
object), but the sidecar keeps them as labeled hard negatives -- the
information "the model/labeler thought X was here and was wrong" survives
for the next training round instead of vanishing, per Fix 4's "harvest
recurring false positives" loop (folded into A2 step 6's existing iterate
step, not a separate process).

Bootstrap-model auto-label class assignment: a presence-only bootstrap model
(scripts/bootstrap/train_bootstrap.py) only ever outputs one of the five
BOOTSTRAP_CLASSES (helmet/eyeshield/vest/suit/boots -- no proper/improper
judgment). Since a YOLO label line needs a real class index the moment it's
written, draft boxes from auto-label default to that category's `_proper`
variant (the more common real-world case) and are drawn with a dashed
outline + "?" marker so it's visually obvious these are unconfirmed guesses,
not human-reviewed labels -- a design decision made here, not specified in
the doc, flagged in code rather than silently assumed.

Usage:
  python label_tool.py --images /path/to/images [--labels /path/to/labels]
  python label_tool.py --images ... --model runs/train/safewatch_ppe_bootstrap/weights/best.pt
"""

import argparse
import json
import sys
import tkinter as tk
from dataclasses import dataclass, field
from pathlib import Path
from tkinter import messagebox
from typing import Optional

from PIL import Image, ImageTk

# Path(__file__).parent doesn't reliably resolve inside a PyInstaller
# --onefile bundle (B3/B5) -- bundled data files (--add-data) get extracted
# to sys._MEIPASS at runtime instead, a different location than the script's
# own __file__. Check for the frozen case explicitly rather than assuming
# the dev-mode path works unchanged once packaged.
if getattr(sys, "frozen", False):
    CONFIG_PATH = Path(sys._MEIPASS) / "keybinds.json"
    TAXONOMY_PATH = Path(sys._MEIPASS) / "ppe_taxonomy.json"
else:
    CONFIG_PATH = Path(__file__).parent / "keybinds.json"
    # S4.2: the ONE class list, shared with AIserver's ppe_detector.py
    TAXONOMY_PATH = Path(__file__).resolve().parents[2] / "server" / "AIserver" / "app" / "models" / "ppe_taxonomy.json"

# S4.2: class index = position in ppe_taxonomy.json `classes` (the trained model's id order),
# NOT alphabetical: an alphabetical index wrote labels the model reads as other classes.
TAXONOMY_CLASSES: list[str] = json.loads(TAXONOMY_PATH.read_text(encoding="utf-8"))["classes"]

# Presence-only classes a bootstrap model can output (see module docstring
# for why auto-label defaults these to the _proper variant on arrival).
# helmet / vest / suit have no class any more (no helmet, no vest; suit can't
# separate upper from lower, CLASSES.md §3): their boxes are skipped.
BOOTSTRAP_CATEGORY_TO_PROPER = {
    "eyeshield": "eyeshield_proper",
    "boots": "steel_toe_proper",
}


def load_config() -> dict:
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    unknown = [c for c in config["classes"].values() if c not in TAXONOMY_CLASSES]
    if unknown:
        raise SystemExit(f"keybinds.json classes not in ppe_taxonomy.json: {unknown}")
    return config


@dataclass
class Box:
    # Normalized YOLO format (0-1), same convention as the .txt files.
    cx: float
    cy: float
    w: float
    h: float
    class_name: Optional[str]  # None = drawn but not yet assigned a class
    uncertain: bool = False
    is_draft_guess: bool = False  # true only for un-reviewed bootstrap auto-label boxes
    # Fix 4: a confirmed-wrong detection at this exact location -- kept (not
    # deleted) as a labeled hard negative. class_name, if any, records what
    # it was wrongly guessed/labeled as, for record; never written to the
    # .txt as a real training label. Mutually exclusive with `uncertain` --
    # "confirmed wrong" and "not sure" are contradictory judgments.
    is_false_positive: bool = False

    def to_pixels(self, img_w: int, img_h: int) -> tuple[int, int, int, int]:
        x1 = (self.cx - self.w / 2) * img_w
        y1 = (self.cy - self.h / 2) * img_h
        x2 = (self.cx + self.w / 2) * img_w
        y2 = (self.cy + self.h / 2) * img_h
        return int(x1), int(y1), int(x2), int(y2)

    @classmethod
    def from_pixels(cls, x1, y1, x2, y2, img_w, img_h, class_name=None, uncertain=False,
                     is_draft_guess=False, is_false_positive=False):
        x1, x2 = sorted((x1, x2))
        y1, y2 = sorted((y1, y2))
        return cls(
            cx=(x1 + x2) / 2 / img_w,
            cy=(y1 + y2) / 2 / img_h,
            w=(x2 - x1) / img_w,
            h=(y2 - y1) / img_h,
            class_name=class_name,
            uncertain=uncertain,
            is_draft_guess=is_draft_guess,
            is_false_positive=is_false_positive,
        )


@dataclass
class ImageAnnotation:
    boxes: list[Box] = field(default_factory=list)
    image_uncertain: bool = False


class UndoStack:
    """Stores deep-copied box lists (cheap at this scale) rather than diffs --
    simplest correct implementation for a tool with, realistically, dozens of
    boxes per image, not thousands."""

    def __init__(self):
        self._stack: list[list[Box]] = []

    def push(self, boxes: list[Box]):
        import copy
        self._stack.append(copy.deepcopy(boxes))
        if len(self._stack) > 50:
            self._stack.pop(0)

    def pop(self) -> Optional[list[Box]]:
        return self._stack.pop() if self._stack else None

    def clear(self):
        self._stack.clear()


class ModelWrapper:
    """Thin wrapper so the rest of the tool doesn't care whether a model is
    configured at all (B0.3). Loaded once at startup (B2), not per image."""

    def __init__(self, model_path: Optional[str], confidence: float):
        self.model = None
        self.confidence = confidence
        self.category_names: list[str] = []
        if model_path:
            from ultralytics import YOLO
            self.model = YOLO(model_path)
            self.category_names = list(self.model.names.values())
            print(f"Model loaded: {model_path} ({len(self.category_names)} classes: {self.category_names})")

    @property
    def configured(self) -> bool:
        return self.model is not None

    def infer(self, image_path: Path, img_w: int, img_h: int) -> list[Box]:
        if not self.configured:
            return []
        results = self.model.predict(source=str(image_path), conf=self.confidence, verbose=False)
        boxes = []
        if results:
            for b in results[0].boxes:
                cls_id = int(b.cls[0])
                cls_name = self.model.names.get(cls_id, str(cls_id))
                x1, y1, x2, y2 = b.xyxy[0].tolist()
                # Bootstrap model output is presence-only (a bare category
                # name like "helmet", not "helmet_proper") -- default to the
                # proper variant as a draft guess needing human confirmation.
                # A model trained on the full 10-class taxonomy would already
                # emit e.g. "helmet_improper" directly; only remap when the
                # raw class name isn't already one of the full taxonomy names.
                is_draft = cls_name in BOOTSTRAP_CATEGORY_TO_PROPER
                target_class = BOOTSTRAP_CATEGORY_TO_PROPER.get(cls_name, cls_name)
                if target_class not in TAXONOMY_CLASSES:
                    continue   # e.g. a bootstrap "helmet"/"vest"/"suit" box: no such class now
                boxes.append(Box.from_pixels(x1, y1, x2, y2, img_w, img_h,
                                              class_name=target_class, is_draft_guess=is_draft))
        return boxes


class LabelStore:
    """Reads/writes the YOLO .txt + .uncertain.json sidecar pair for one
    image. Class-index<->name mapping is the ORDER of ppe_taxonomy.json's
    `classes` (S4.2), i.e. the trained model's ids. (It used to be the
    keybinds sorted alphabetically, which no longer matches the model.)"""

    def __init__(self, class_names: list[str]):
        self.class_names = list(class_names)
        self.class_to_index = {name: i for i, name in enumerate(self.class_names)}
        self.index_to_class = {i: name for name, i in self.class_to_index.items()}

    def label_path_for(self, labels_dir: Path, image_path: Path) -> Path:
        return labels_dir / (image_path.stem + ".txt")

    def sidecar_path_for(self, labels_dir: Path, image_path: Path) -> Path:
        return labels_dir / (image_path.stem + ".uncertain.json")

    def exists(self, labels_dir: Path, image_path: Path) -> bool:
        return self.label_path_for(labels_dir, image_path).exists()

    def load(self, labels_dir: Path, image_path: Path) -> ImageAnnotation:
        txt_path = self.label_path_for(labels_dir, image_path)
        sidecar_path = self.sidecar_path_for(labels_dir, image_path)

        boxes = []
        if txt_path.exists():
            uncertain_indices = set()
            image_uncertain = False
            false_positives = []
            if sidecar_path.exists():
                sidecar = json.loads(sidecar_path.read_text())
                uncertain_indices = set(sidecar.get("box_indices", []))
                image_uncertain = sidecar.get("image_uncertain", False)
                false_positives = sidecar.get("false_positives", [])

            for i, line in enumerate(txt_path.read_text().strip().splitlines()):
                if not line.strip():
                    continue
                parts = line.split()
                cls_id = int(parts[0])
                cx, cy, w, h = (float(p) for p in parts[1:5])
                boxes.append(Box(
                    cx=cx, cy=cy, w=w, h=h,
                    class_name=self.index_to_class.get(cls_id),
                    uncertain=i in uncertain_indices,
                ))

            # False-positive boxes never made it into the .txt (they're not
            # a real training label) -- reconstruct them from the sidecar so
            # they still display, and can still be un-marked, next session.
            for fp in false_positives:
                boxes.append(Box(
                    cx=fp["cx"], cy=fp["cy"], w=fp["w"], h=fp["h"],
                    class_name=fp.get("guessed_class"),
                    is_false_positive=True,
                ))

            return ImageAnnotation(boxes=boxes, image_uncertain=image_uncertain)

        return ImageAnnotation(boxes=[])

    def save(self, labels_dir: Path, image_path: Path, annotation: ImageAnnotation):
        labels_dir.mkdir(parents=True, exist_ok=True)
        txt_path = self.label_path_for(labels_dir, image_path)
        sidecar_path = self.sidecar_path_for(labels_dir, image_path)

        lines = []
        uncertain_indices = []
        false_positives = []
        for box in annotation.boxes:
            if box.is_false_positive:
                # Fix 4: never written to the .txt as a real label -- kept
                # in the sidecar as a labeled hard negative instead.
                false_positives.append({
                    "cx": box.cx, "cy": box.cy, "w": box.w, "h": box.h,
                    "guessed_class": box.class_name,
                })
                continue
            if box.class_name is None:
                continue  # drawn but never assigned a class -- not saveable yet
            cls_id = self.class_to_index[box.class_name]
            # index into `lines`, matching what's actually about to be
            # written -- box_indices must line up with .txt line numbers.
            uncertain_indices_this_box = len(lines)
            lines.append(f"{cls_id} {box.cx:.6f} {box.cy:.6f} {box.w:.6f} {box.h:.6f}")
            if box.uncertain:
                uncertain_indices.append(uncertain_indices_this_box)

        txt_path.write_text("\n".join(lines))

        if uncertain_indices or annotation.image_uncertain or false_positives:
            sidecar_path.write_text(json.dumps({
                "image_uncertain": annotation.image_uncertain,
                "box_indices": uncertain_indices,
                "false_positives": false_positives,
            }))
        elif sidecar_path.exists():
            sidecar_path.unlink()


class LabelToolApp:
    HANDLE_SIZE = 8

    def __init__(self, root: tk.Tk, images_dir: Path, labels_dir: Path, model: ModelWrapper, config: dict):
        self.root = root
        self.images_dir = images_dir
        self.labels_dir = labels_dir
        self.model = model
        self.config = config
        self.store = LabelStore(TAXONOMY_CLASSES)

        self.image_paths = sorted(
            p for p in images_dir.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png")
        )
        if not self.image_paths:
            raise SystemExit(f"No images found in {images_dir}")

        self.index = 0
        self.annotation = ImageAnnotation(boxes=[])
        self.undo_stack = UndoStack()
        self.selected_box: Optional[int] = None
        self.drag_start: Optional[tuple[int, int]] = None
        self.drag_mode: Optional[str] = None  # "new" | "move" | "resize"
        self.resize_corner: Optional[str] = None
        self.tk_image = None
        self.img_w = self.img_h = 0
        self.dirty = False

        self._build_ui()
        self._bind_keys()
        self.load_image(0)

    # ── UI scaffolding ────────────────────────────────────────────────

    def _build_ui(self):
        self.root.title("SafeWatch Label Tool")
        self.canvas = tk.Canvas(self.root, bg="#111", cursor="cross")
        self.canvas.pack(side=tk.TOP, fill=tk.BOTH, expand=True)

        self.status_bar = tk.Label(self.root, anchor="w", justify="left",
                                    font=("Consolas", 10), bg="#1a1a1a", fg="#eee")
        self.status_bar.pack(side=tk.BOTTOM, fill=tk.X)

        legend = " | ".join(f"{k}:{v}" for k, v in self.config["classes"].items())
        legend += (f" | {self.config['uncertain_key'].upper()}:uncertain"
                   f" | {self.config['false_positive_key'].upper()}:false-positive"
                   f" | Ctrl+Z:undo | Del:delete | ←/→:nav | Ctrl+R:re-run")
        self.legend_bar = tk.Label(self.root, text=legend, anchor="w",
                                    font=("Consolas", 9), bg="#0a0a0a", fg="#999", wraplength=1200)
        self.legend_bar.pack(side=tk.BOTTOM, fill=tk.X)

        self.canvas.bind("<ButtonPress-1>", self.on_mouse_down)
        self.canvas.bind("<B1-Motion>", self.on_mouse_drag)
        self.canvas.bind("<ButtonRelease-1>", self.on_mouse_up)

    def _bind_keys(self):
        for key in self.config["classes"]:
            self.root.bind(key, self.on_class_key)
        self.root.bind(self.config["uncertain_key"], self.on_uncertain_key)
        self.root.bind(self.config["false_positive_key"], self.on_false_positive_key)
        self.root.bind(self.config["undo_key"], self.on_undo)
        self.root.bind(self.config["delete_key"], self.on_delete)
        self.root.bind(self.config["prev_key"], lambda e: self.navigate(-1))
        self.root.bind(self.config["next_key"], lambda e: self.navigate(1))
        self.root.bind(self.config["rerun_inference_key"], self.on_rerun_inference)

    # ── Image loading / saving ───────────────────────────────────────

    def load_image(self, index: int):
        self.index = index
        path = self.image_paths[index]

        pil_img = Image.open(path)
        self.img_w, self.img_h = pil_img.size
        self.tk_image = ImageTk.PhotoImage(pil_img)
        self.canvas.config(width=min(self.img_w, 1400), height=min(self.img_h, 900))
        self.canvas.delete("all")
        self.canvas.create_image(0, 0, anchor="nw", image=self.tk_image)

        # The one hard rule: existing saved work always wins over inference.
        if self.store.exists(self.labels_dir, path):
            self.annotation = self.store.load(self.labels_dir, path)
        elif self.model.configured:
            boxes = self.model.infer(path, self.img_w, self.img_h)
            self.annotation = ImageAnnotation(boxes=boxes)
            self.dirty = True  # auto-labeled but not yet saved
        else:
            self.annotation = ImageAnnotation(boxes=[])

        self.selected_box = None
        self.undo_stack.clear()
        self.redraw()

    def autosave(self):
        if self.dirty:
            self.store.save(self.labels_dir, self.image_paths[self.index], self.annotation)
            self.dirty = False

    def navigate(self, delta: int):
        self.autosave()
        new_index = self.index + delta
        if 0 <= new_index < len(self.image_paths):
            self.load_image(new_index)

    # ── Drawing ───────────────────────────────────────────────────────

    def redraw(self):
        self.canvas.delete("box")
        for i, box in enumerate(self.annotation.boxes):
            x1, y1, x2, y2 = box.to_pixels(self.img_w, self.img_h)
            color = self._color_for(box)
            width = 3 if i == self.selected_box else 2
            dash = (2, 2) if box.is_false_positive else ((4, 2) if box.is_draft_guess else None)
            self.canvas.create_rectangle(x1, y1, x2, y2, outline=color, width=width, dash=dash, tags="box")
            if box.is_false_positive:
                # X marker through the box -- distinguishable at a glance
                # from a draft-guess dashed outline even at small sizes.
                self.canvas.create_line(x1, y1, x2, y2, fill=color, width=width, tags="box")
                self.canvas.create_line(x1, y2, x2, y1, fill=color, width=width, tags="box")
            label = box.class_name or "?"
            if box.uncertain:
                label += " [uncertain]"
            if box.is_draft_guess:
                label += " ?"
            if box.is_false_positive:
                label += " [FALSE POSITIVE]"
            self.canvas.create_text(x1 + 4, y1 - 10, text=label, anchor="nw", fill=color, tags="box",
                                     font=("Consolas", 9, "bold"))
        self._update_status()

    def _color_for(self, box: Box) -> str:
        if box.is_false_positive:
            return self.config["class_colors"].get("false_positive", "#a855f7")
        if box.uncertain:
            return self.config["class_colors"].get("uncertain", "#f59e0b")
        if box.class_name:
            return self.config["class_colors"].get(box.class_name, "#38bdf8")
        return "#38bdf8"

    def _update_status(self):
        path = self.image_paths[self.index]
        n_boxes = len(self.annotation.boxes)
        n_uncertain = sum(1 for b in self.annotation.boxes if b.uncertain)
        n_draft = sum(1 for b in self.annotation.boxes if b.is_draft_guess)
        n_false_positive = sum(1 for b in self.annotation.boxes if b.is_false_positive)
        dirty_marker = " [unsaved]" if self.dirty else ""
        img_uncertain = " [IMAGE UNCERTAIN]" if self.annotation.image_uncertain else ""
        self.status_bar.config(
            text=f"[{self.index + 1}/{len(self.image_paths)}] {path.name}  "
                 f"boxes:{n_boxes} uncertain:{n_uncertain} draft-guesses:{n_draft} "
                 f"false-positives:{n_false_positive}"
                 f"{dirty_marker}{img_uncertain}"
        )

    # ── Mouse handling: draw / move / resize ────────────────────────

    def _hit_test(self, x: int, y: int) -> tuple[Optional[int], Optional[str]]:
        """Returns (box_index, 'resize:<corner>' | 'move' | None) for whatever's under (x, y)."""
        for i, box in enumerate(self.annotation.boxes):
            x1, y1, x2, y2 = box.to_pixels(self.img_w, self.img_h)
            corners = {"nw": (x1, y1), "ne": (x2, y1), "sw": (x1, y2), "se": (x2, y2)}
            for name, (cx, cy) in corners.items():
                if abs(x - cx) <= self.HANDLE_SIZE and abs(y - cy) <= self.HANDLE_SIZE:
                    return i, f"resize:{name}"
            if x1 <= x <= x2 and y1 <= y <= y2:
                return i, "move"
        return None, None

    def on_mouse_down(self, event):
        i, mode = self._hit_test(event.x, event.y)
        if i is not None:
            self.selected_box = i
            self.undo_stack.push(self.annotation.boxes)
            if mode.startswith("resize:"):
                self.drag_mode = "resize"
                self.resize_corner = mode.split(":")[1]
            else:
                self.drag_mode = "move"
            self.drag_start = (event.x, event.y)
        else:
            self.selected_box = None
            self.drag_mode = "new"
            self.drag_start = (event.x, event.y)
        self.redraw()

    def on_mouse_drag(self, event):
        if self.drag_mode == "new" and self.drag_start:
            self.canvas.delete("preview")
            x0, y0 = self.drag_start
            self.canvas.create_rectangle(x0, y0, event.x, event.y, outline="#38bdf8", width=2, tags="preview")

        elif self.drag_mode == "move" and self.selected_box is not None:
            box = self.annotation.boxes[self.selected_box]
            dx = (event.x - self.drag_start[0]) / self.img_w
            dy = (event.y - self.drag_start[1]) / self.img_h
            box.cx += dx
            box.cy += dy
            self.drag_start = (event.x, event.y)
            self.dirty = True
            self.redraw()

        elif self.drag_mode == "resize" and self.selected_box is not None:
            box = self.annotation.boxes[self.selected_box]
            x1, y1, x2, y2 = box.to_pixels(self.img_w, self.img_h)
            if "n" in self.resize_corner: y1 = event.y
            if "s" in self.resize_corner: y2 = event.y
            if "w" in self.resize_corner: x1 = event.x
            if "e" in self.resize_corner: x2 = event.x
            updated = Box.from_pixels(x1, y1, x2, y2, self.img_w, self.img_h,
                                       class_name=box.class_name, uncertain=box.uncertain)
            self.annotation.boxes[self.selected_box] = updated
            self.dirty = True
            self.redraw()

    def on_mouse_up(self, event):
        if self.drag_mode == "new" and self.drag_start:
            self.canvas.delete("preview")
            x0, y0 = self.drag_start
            if abs(event.x - x0) > 5 and abs(event.y - y0) > 5:
                self.undo_stack.push(self.annotation.boxes)
                new_box = Box.from_pixels(x0, y0, event.x, event.y, self.img_w, self.img_h, class_name=None)
                self.annotation.boxes.append(new_box)
                self.selected_box = len(self.annotation.boxes) - 1
                self._commit()
        elif self.drag_mode in ("move", "resize"):
            # Box position/size already updated live during on_mouse_drag
            # (dirty=True set there); this is just the "drag finished" point
            # to actually persist it, not on every intermediate mouse-move.
            self._commit()

        self.drag_mode = None
        self.drag_start = None

    # ── Keyboard actions ─────────────────────────────────────────────

    def _commit(self):
        """Mark dirty, persist immediately, redraw. Used after every DISCRETE
        completed action (class assign, uncertain toggle, undo, delete,
        new-box creation, manual re-run) so a mid-session kill with no
        manual save never loses a completed edit (B4's explicit test case).
        Continuous drag motion (on_mouse_drag) deliberately does NOT call
        this on every tick -- see on_mouse_up, which commits once the drag
        finishes instead of spamming a disk write per mouse-move event."""
        self.dirty = True
        self.autosave()
        self.redraw()

    def on_class_key(self, event):
        if self.selected_box is None:
            return
        class_name = self.config["classes"].get(event.keysym) or self.config["classes"].get(event.char)
        if not class_name:
            return
        self.undo_stack.push(self.annotation.boxes)
        box = self.annotation.boxes[self.selected_box]
        box.class_name = class_name
        box.is_draft_guess = False  # a human just confirmed/reassigned it
        self._commit()

    def on_uncertain_key(self, event):
        self.undo_stack.push(self.annotation.boxes)
        if self.selected_box is not None:
            box = self.annotation.boxes[self.selected_box]
            box.uncertain = not box.uncertain
        else:
            self.annotation.image_uncertain = not self.annotation.image_uncertain
        self._commit()

    def on_false_positive_key(self, event):
        """Fix 4: mark the selected box as a confirmed-wrong detection --
        distinct from Delete (which silently discards it). The box is kept,
        drawn with an X + dotted outline, and persisted as a labeled hard
        negative in the sidecar rather than written to the .txt."""
        if self.selected_box is None:
            return
        self.undo_stack.push(self.annotation.boxes)
        box = self.annotation.boxes[self.selected_box]
        box.is_false_positive = not box.is_false_positive
        if box.is_false_positive:
            box.uncertain = False  # mutually exclusive -- "confirmed wrong" isn't "not sure"
        self._commit()

    def on_undo(self, event):
        prev = self.undo_stack.pop()
        if prev is not None:
            self.annotation.boxes = prev
            self.selected_box = None
            self._commit()

    def on_delete(self, event):
        if self.selected_box is None:
            return
        self.undo_stack.push(self.annotation.boxes)
        del self.annotation.boxes[self.selected_box]
        self.selected_box = None
        self._commit()

    def on_rerun_inference(self, event):
        if not self.model.configured:
            messagebox.showinfo("No model configured", "Start the tool with --model to use manual re-run.")
            return
        if self.annotation.boxes:
            if not messagebox.askyesno(
                "Overwrite existing annotation?",
                f"This image already has {len(self.annotation.boxes)} box(es). "
                "Manual re-run replaces ALL of them with fresh inference output. Continue?",
            ):
                return
        self.undo_stack.push(self.annotation.boxes)
        path = self.image_paths[self.index]
        self.annotation = ImageAnnotation(boxes=self.model.infer(path, self.img_w, self.img_h))
        self.selected_box = None
        self._commit()

    def on_close(self):
        self.autosave()
        self.root.destroy()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--images", type=Path, required=True, help="Folder of images to label")
    parser.add_argument("--labels", type=Path, default=None, help="Output folder for .txt labels (default: <images>/../labels)")
    parser.add_argument("--model", type=str, default=None, help="Optional .pt weights for live auto-label on open (B2)")
    parser.add_argument("--confidence", type=float, default=0.45, help="Auto-label confidence threshold (B2 default ~0.4-0.5)")
    args = parser.parse_args()

    labels_dir = args.labels or (args.images.parent / "labels")
    config = load_config()
    model = ModelWrapper(args.model, args.confidence)

    root = tk.Tk()
    app = LabelToolApp(root, args.images, labels_dir, model, config)
    root.protocol("WM_DELETE_WINDOW", app.on_close)
    root.mainloop()


if __name__ == "__main__":
    main()
