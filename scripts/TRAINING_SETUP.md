# SafeWatch — AI Training Guide
### From Zero to a Working Model — Step by Step

---

## Before You Start — Read This

This guide assumes you know nothing. Every single command is written out exactly.
You copy it, paste it, press Enter. That is all you need to do.

**What we are building:**
A computer vision model that looks at camera footage and detects
whether construction workers are wearing proper PPE (helmet, vest, boots, glasses).

**The full process takes 3 stages:**
```
Stage 1 — Prepare         Stage 2 — Label           Stage 3 — Train
─────────────────         ───────────────           ───────────────
Install Python       →    Upload frames to  →       Run the training
Create .venv              Roboflow                  script
Install packages          Draw boxes around         Wait for it to finish
Extract video frames      PPE items                 Copy best.pt to AIserver
```

**Time estimate:**
- Setup + frame extraction: 30 minutes
- Labelling in Roboflow: 2–5 hours (depends on how many images)
- Training with GPU: 20–40 minutes
- Training with CPU only: 4–12 hours

---

## Part 0 — Install Python (skip if already installed)

### Check if Python is already installed

Open **PowerShell** (press `Win + R`, type `powershell`, press Enter) and run:

```powershell
python --version
```

If you see something like `Python 3.11.9` — you're good, skip to Part 1.

If you see `Python was not found` — install it now:

### Install Python 3.11

1. Go to: **https://www.python.org/downloads/**
2. Click the big yellow **Download Python 3.11.x** button
3. Run the installer
4. **IMPORTANT:** On the first screen, tick the checkbox that says
   **"Add Python to PATH"** before clicking Install Now
5. Click **Install Now**
6. When done, close the installer

Verify it worked — open a **new** PowerShell window and run:
```powershell
python --version
```
You should now see `Python 3.11.x`.

---

## Part 1 — Open the Project Folder in PowerShell

Every command in this guide must be run from inside the SafeWatch project folder.

Open PowerShell and run:

```powershell
cd "c:\Projects\Thesis\2026\SafeWatch"
```

You should now see:
```
PS C:\Projects\Thesis\2026\SafeWatch>
```

**Keep this window open for the entire guide.**
If you close it and reopen, run the `cd` command again before doing anything else.

---

## Part 2 — Create the Virtual Environment (.venv)

### What is a .venv?

A `.venv` (virtual environment) is an isolated box for Python packages.
Instead of installing packages globally on your PC and potentially breaking other
Python projects, every package we install goes inside this box.
It lives in the `SafeWatch/.venv/` folder.

**You only create it once.**

### Create the .venv

Make sure you are in the SafeWatch folder (your prompt shows `SafeWatch>`), then run:

```powershell
python -m venv .venv
```

Nothing dramatic happens — it just creates the `.venv` folder. This takes about 30 seconds.

### Activate the .venv

You must activate the environment every time you open a new terminal.
Think of it as "opening the box" before using what's inside.

```powershell
.venv\Scripts\activate
```

Your prompt changes — it now shows `(.venv)` at the start:

```
(.venv) PS C:\Projects\Thesis\2026\SafeWatch>
```

That `(.venv)` prefix means the environment is active. Any package you install
now goes inside the box, not on your whole PC.

> **If you close PowerShell and reopen it**, you must run both commands again:
> ```powershell
> cd "c:\Projects\Thesis\2026\SafeWatch"
> .venv\Scripts\activate
> ```

---

## Part 3 — Install All Required Packages

With the `.venv` active (you see `(.venv)` in the prompt), install the packages.

### Step 3A — Check if you have an NVIDIA GPU

```powershell
nvidia-smi
```

- If you see a table with "NVIDIA-SMI", GPU version, driver info — **you have a GPU → use Option A**
- If you see `'nvidia-smi' is not recognized` — **use Option B (CPU only)**

---

### Option A — Install with GPU support (NVIDIA)

Run these commands **one at a time**, wait for each to finish before running the next:

**Install PyTorch with CUDA 12.1:**
```powershell
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121
```
This downloads ~2.5 GB. It will take a few minutes. You will see a progress bar.

**Install Ultralytics (YOLO26):**
```powershell
pip install ultralytics>=8.3.0
```

**Install OpenCV and NumPy (for frame extraction):**
```powershell
pip install opencv-python>=4.8.0 numpy>=1.24.0
```

---

### Option B — Install CPU only (no GPU)

Run these commands one at a time:

**Install PyTorch CPU version:**
```powershell
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
```
This downloads ~500 MB.

**Install Ultralytics (YOLO26):**
```powershell
pip install ultralytics>=8.3.0
```

**Install OpenCV and NumPy:**
```powershell
pip install opencv-python>=4.8.0 numpy>=1.24.0
```

---

### Step 3B — Verify everything installed correctly

Run this:
```powershell
python -c "import torch; print('PyTorch:', torch.__version__); print('CUDA:', torch.cuda.is_available()); from ultralytics import YOLO; import cv2; print('All packages OK')"
```

**GPU users** should see:
```
PyTorch: 2.x.x+cu121
CUDA: True
All packages OK
```

**CPU users** should see:
```
PyTorch: 2.x.x+cpu
CUDA: False
All packages OK
```

If you see `All packages OK` at the end — you are ready. Move on.

If you see an error — check the Troubleshooting section at the bottom of this guide.

---

## Part 4 — Extract Frames from Your Videos

### What this does

Your raw footage is videos (`.MP4` files). The AI cannot learn from videos directly —
it needs individual images (frames). This script pulls out one image every 40 frames,
which for a 30 FPS video means roughly one image every 1.3 seconds.

### Step 4A — Put your videos in the input folder

Copy your `.MP4` drone footage files into:
```
scripts\exrtract_Frames\input\
```

You should have files like `DJI_0374.MP4`, `DJI_0375.MP4`, etc. already there.

### Step 4B — Run the frame extractor

Make sure your `.venv` is active (`(.venv)` in prompt), then run:

```powershell
python scripts\exrtract_Frames\extract_frames.py scripts\exrtract_Frames\input\
```

You will see output like:
```
[1/7] Processing: DJI_0374.MP4
  Resolution: 3840x2160
  Original FPS: 29.97
  Duration: 124.35s
  Extracting every 40 frames (~0.75 FPS)
  ✓ Extracted 93 frames

[2/7] Processing: DJI_0375.MP4
  ...
```

When finished, all your extracted frames are in:
```
scripts\exrtract_Frames\extracted_frames\
├── DJI_0374\
│   ├── frame_000000.jpg
│   ├── frame_000001.jpg
│   └── ...
└── DJI_0375\
    └── ...
```

Open that folder and look at the images — you should see clear shots of workers.

### Optional: Change how many frames are extracted

If you want more frames (more training data), lower the interval number.
If you want fewer frames, raise it.

```powershell
# 1 frame every 20 frames (double the images, double the labelling work)
python scripts\exrtract_Frames\extract_frames.py scripts\exrtract_Frames\input\ -n 20

# 1 frame every 60 frames (fewer images, less labelling work)
python scripts\exrtract_Frames\extract_frames.py scripts\exrtract_Frames\input\ -n 60
```

---

## Part 5 — Label Images in Roboflow

This is the most time-consuming part. You are teaching the AI what PPE looks like
by drawing boxes around each item in every image.

### Step 5A — Create a Roboflow account

1. Go to **https://roboflow.com**
2. Click **Sign Up** — it's free
3. Create an account

### Step 5B — Create a new project

1. Click **+ New Project**
2. Fill in:
   - **Project Name:** `SafeWatch PPE`
   - **Annotation Group:** `PPE`
   - **Project Type:** `Object Detection`
3. Click **Create Project**

### Step 5C — Upload your extracted frames

1. Click **Upload Data**
2. Drag and drop all the `.jpg` files from:
   ```
   scripts\exrtract_Frames\extracted_frames\
   ```
   You can select all folders at once and drag them in.
3. Click **Save and Continue**
4. When it asks about splitting — choose **"Upload all images to training set"**
   (we will handle the split ourselves later)

### Step 5D — Label the images

This is the core work. For every image:

1. Click an image to open the annotation editor
2. Draw a bounding box around each PPE item
3. Select the class name from the list

**The exact 10 class names you must use** (copy these exactly — spelling matters):

| Class Name | What to draw a box around |
|------------|---------------------------|
| `person` | The full body of each person in the image |
| `head` | Just the head/helmet area |
| `eyeshield_proper` | Safety glasses that are being worn correctly |
| `eyeshield_improper` | Missing glasses OR glasses pushed up on forehead |
| `torso_proper` | Hi-vis safety vest worn correctly |
| `torso_improper` | No vest, or vest hanging open, or wrong vest |
| `legs_proper` | Safety trousers / work pants worn correctly |
| `legs_improper` | Regular jeans, shorts, or missing leg protection |
| `steel-toe_proper` | Safety boots worn correctly |
| `steel-toe_improper` | Sneakers, sandals, or no footwear visible |

**Tips for labelling:**
- Draw tight boxes — just around the item, not a lot of background
- Label every person in the image, not just one
- If you cannot see a body part (e.g. legs are cut off by image edge) — skip that class
- Label `person` first so you know how many people need all their PPE checked
- Aim for at least 200–300 labelled images for decent results

### Step 5E — Export the labelled dataset

Once labelling is done:

1. Click **Generate** (top menu)
2. Keep all defaults, click **Generate**
3. When ready, click **Export Dataset**
4. Choose format: **YOLOv8**
5. Click **show download code** → choose **download zip to computer**
6. Download the zip file

### Step 5F — Place the export in the dataset folder

1. Unzip the downloaded file
2. Copy the entire unzipped folder contents into:
   ```
   scripts\dataset\1\
   ```

The folder should look like this after copying:
```
scripts\dataset\1\
├── data.yaml
├── README.roboflow.txt
└── train\
    ├── images\
    │   ├── frame_000000_jpg.rf.abc123.jpg
    │   └── ...
    └── labels\
        ├── frame_000000_jpg.rf.abc123.txt
        └── ...
```

> If you have multiple dataset versions from Roboflow (e.g. different batches of images),
> place them in `scripts\dataset\2\` and `scripts\dataset\3\` the same way.
> You already have datasets in folders 1, 2, and 3 — they are ready.

---

## Part 6 — Merge and Split the Dataset

Your 3 dataset folders have a total of 321 labelled images.
This script combines them all and splits them into 3 groups:

| Group | Purpose | Size |
|-------|---------|------|
| **Train** (70%) | The AI learns from these | 224 images |
| **Valid** (15%) | Checks progress during training | 48 images |
| **Test** (15%) | Final accuracy test at the end | 49 images |

Make sure your `.venv` is active, then run:

```powershell
python scripts\prepare_dataset.py
```

You will see:
```
============================================================
SafeWatch Dataset Merger & Splitter
============================================================

Total valid pairs found: 321
Split (70/15/15):  224 train  /  48 valid  /  49 test

Copying files...
  train: 224 pairs
  valid: 48 pairs
  test:  49 pairs

Writing data.yaml...
  Written: scripts\dataset\merged\data.yaml

============================================================
Done!  Output: scripts\dataset\merged
============================================================
```

The merged dataset is now at `scripts\dataset\merged\`.
You do not need to touch anything in there — the training script reads it automatically.

> If you add more images to your dataset and want to retrain, just re-run this
> command and it will rebuild `merged\` from scratch.

---

## Part 7 — Train the Model

This is the step where the AI actually learns. The training script:
1. Downloads the base YOLO26 medium model from the internet (~50 MB, happens once)
2. Trains it on your labelled images
3. Saves checkpoints every 10 epochs
4. Saves the best model when training completes

### Start training

Make sure your `.venv` is active, then:

**GPU training (recommended):**
```powershell
python scripts\yoloTraining\train.py
```

**CPU training (slow but works):**
```powershell
python scripts\yoloTraining\train.py --device cpu --batch 4 --epochs 50
```

### What you see while it trains

After a short startup, you will see a table updating every epoch:

```
Epoch   GPU_mem   box_loss   cls_loss   dfl_loss   Instances   Size
  1/100    2.1G      1.823      3.412      1.201        142      640
  2/100    2.1G      1.654      2.987      1.134        156      640
  3/100    2.1G      1.521      2.701      1.089        139      640
  ...
 10/100    2.1G      1.102      1.843      0.954        148      640
```

**What these numbers mean:**

| Column | Meaning | Good sign |
|--------|---------|-----------|
| `box_loss` | How wrong the box positions are | Getting smaller |
| `cls_loss` | How wrong the class guesses are | Getting smaller |
| `GPU_mem` | How much GPU memory is used | Stays stable |

You will also see a validation summary every few epochs:
```
Class              P      R  mAP50
all            0.721  0.683  0.702
head           0.891  0.854  0.873
person         0.963  0.941  0.952
eyeshield_pr   0.712  0.668  0.691
```

`mAP50` above 0.70 is good. Above 0.80 is great.

### Can I stop and resume training?

Yes. Press `Ctrl + C` to stop.

To resume from where it stopped:
```powershell
python scripts\yoloTraining\train.py --resume
```

### Training options

```powershell
# Train for more epochs (better accuracy, takes longer)
python scripts\yoloTraining\train.py --epochs 200

# Reduce batch size if you get "out of memory" error
python scripts\yoloTraining\train.py --batch 8

# Both at once
python scripts\yoloTraining\train.py --epochs 200 --batch 8
```

### How long will it take?

| Hardware | 100 epochs |
|----------|-----------|
| RTX 3060 (6 GB) | ~25 minutes |
| RTX 3090 (24 GB) | ~10 minutes |
| GTX 1660 (6 GB) | ~45 minutes |
| CPU (Intel i7) | ~8–12 hours |
| CPU (Intel i5) | ~12–18 hours |

---

## Part 8 — Read the Final Results

When training finishes, it automatically tests on the images the AI has never seen
(the 49 test images). You will see a report like:

```
Speed: 0.1ms preprocess, 4.2ms inference per image

Class                Images  Instances    P       R   mAP50
─────────────────────────────────────────────────────────────
all                      49       312  0.843   0.791   0.821
person                   49        49  0.963   0.941   0.952
head                     49        49  0.891   0.854   0.873
eyeshield_proper         49        41  0.876   0.821   0.854
eyeshield_improper       49        38  0.812   0.763   0.798
torso_proper             49        46  0.831   0.789   0.811
torso_improper           49        12  0.743   0.698   0.721
legs_proper              49        45  0.854   0.812   0.834
legs_improper            49         8  0.712   0.667   0.691
steel-toe_proper         49        43  0.867   0.831   0.849
steel-toe_improper       49        11  0.743   0.701   0.723
```

**What the numbers mean:**

| Metric | What it asks | Target |
|--------|-------------|--------|
| **P (Precision)** | "When the AI says PPE is improper, is it usually right?" | > 0.80 |
| **R (Recall)** | "Does the AI catch most of the actual violations?" | > 0.70 |
| **mAP50** | Overall accuracy score | > 0.75 = good, > 0.85 = great |

The `all` row is your overall score. If `mAP50` is below 0.60:
- Add more labelled images (especially for the bad-scoring classes)
- Re-run prepare_dataset.py then re-train

### Where are the output files?

```
runs\train\safewatch_ppe_yolo26m\
├── weights\
│   ├── best.pt       ← THE FILE YOU WANT (best accuracy during training)
│   └── last.pt       ← last saved checkpoint
├── results.csv       ← every epoch's metrics in a spreadsheet
├── results.png       ← visual chart of training progress
├── confusion_matrix.png   ← which classes get confused with each other
├── PR_curve.png      ← precision-recall curve
└── val_batch0_pred.jpg    ← sample predictions on validation images
```

Open `results.png` to see how your training went visually —
both loss lines should go down, mAP line should go up.

---

## Part 9 — Copy the Model to the AIserver

Training is done. Now move the best model to where the AIserver expects it.

```powershell
copy runs\train\safewatch_ppe_yolo26m\weights\best.pt server\AIserver\models\ppe.pt
```

Verify it's there:
```powershell
dir server\AIserver\models\
```

You should see `ppe.pt` listed. Done — the AIserver will load this automatically on startup.

---

## Troubleshooting

### "python is not recognized"
Python is not installed or not added to PATH.
Reinstall Python from python.org — make sure you tick **"Add Python to PATH"** during install.

### "(.venv) is not showing in my prompt"
You forgot to activate the environment. Run:
```powershell
.venv\Scripts\activate
```

### "No module named 'ultralytics'" or "No module named 'cv2'"
Your `.venv` is not active. Activate it first, then reinstall:
```powershell
.venv\Scripts\activate
pip install ultralytics>=8.3.0 opencv-python>=4.8.0
```

### "ERROR: data.yaml not found"
You skipped Part 6. Run:
```powershell
python scripts\prepare_dataset.py
```

### "CUDA out of memory" during training
Your GPU does not have enough memory. Reduce the batch size:
```powershell
python scripts\yoloTraining\train.py --batch 8
# or even
python scripts\yoloTraining\train.py --batch 4
```

### Training stopped by itself before 100 epochs
This is **normal** — it is called early stopping. If the model stopped improving
for 30 epochs in a row, training ends automatically to save time.
The `best.pt` file is still saved correctly.

### mAP is below 0.50
Your model is not learning well enough. The most common causes:
1. **Not enough images** — aim for 500+ total labelled images
2. **Bad labels** — boxes drawn loosely or on wrong items
3. **Too few epochs** — try `--epochs 200`
4. **Too few images of a specific class** — add more images showing that PPE item

### The pip install command freezes
Your internet connection may be slow. Wait longer — PyTorch is a large download.
If it truly hangs for more than 10 minutes, press `Ctrl+C` and try again.

### "SSL certificate error" during pip install
```powershell
pip install --trusted-host pypi.org --trusted-host files.pythonhosted.org ultralytics>=8.3.0
```

---

## Quick Reference — Commands in Order

Copy and run these in sequence once your videos and labels are ready:

```powershell
# 1. Navigate to project
cd "c:\Projects\Thesis\2026\SafeWatch"

# 2. Activate environment
.venv\Scripts\activate

# 3. (First time only) Install packages — GPU:
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121
pip install ultralytics>=8.3.0 opencv-python>=4.8.0 numpy>=1.24.0

# 4. Extract video frames
python scripts\exrtract_Frames\extract_frames.py scripts\exrtract_Frames\input\

# --- Label in Roboflow, export to scripts\dataset\1\ ---

# 5. Merge and split dataset
python scripts\prepare_dataset.py

# 6. Train (GPU)
python scripts\yoloTraining\train.py

# 7. Copy the trained model
copy runs\train\safewatch_ppe_yolo26m\weights\best.pt server\AIserver\models\ppe.pt
```

---

## Folder Structure After Completing All Steps

```
SafeWatch\
├── .venv\                            ← Python environment (created in Part 2)
├── scripts\
│   ├── TRAINING_SETUP.md             ← this file
│   ├── prepare_dataset.py            ← Part 6: merge + split
│   ├── dataset\
│   │   ├── 1\train\images + labels\  ← 59 images (from Roboflow)
│   │   ├── 2\train\images + labels\  ← 80 images
│   │   ├── 3\train\images + labels\  ← 182 images
│   │   └── merged\                   ← created by prepare_dataset.py
│   │       ├── data.yaml
│   │       ├── train\   (224 images)
│   │       ├── valid\   (48 images)
│   │       └── test\    (49 images)
│   ├── exrtract_Frames\
│   │   ├── extract_frames.py         ← Part 4: extracts frames
│   │   ├── input\                    ← put .MP4 files here
│   │   └── extracted_frames\         ← output .jpg frames go here
│   └── yoloTraining\
│       └── train.py                  ← Part 7: runs the training
└── runs\train\
    └── safewatch_ppe_yolo26m\
        └── weights\
            └── best.pt               ← Part 9: copy this to AIserver
```
