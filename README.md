# SmartShelf AI — Intelligent Supermarket Shelf Product Detection & Out-of-Stock Monitoring System

## Overview
SmartShelf AI is a full-stack computer vision and retail intelligence platform designed for supermarket shelf product detection, dense overlap refinement (Soft-NMS / Weighted Boxes Fusion), small-object detection (YOLOv8-P2), attention-enhanced feature extraction (CBAM / SE), and geometric shelf-row gap / out-of-stock monitoring.

## Project Structure
- `src/` — React + TypeScript + Tailwind CSS + Recharts frontend workspace (14 research & operational modules)
- `src/utils/` — Pure, unit-tested TypeScript algorithms (`shelfGapDetector.ts`, `nmsPostProcessor.ts`, `syntheticEvaluator.ts`, `datasetValidator.ts`, `dashboardStats.ts`)
- `server.ts` — Express + Vite orchestrator (Port 3000) with JSON persistence (`data/smartshelf_db.json`) and FastAPI health proxy
- `backend/` — Independently deployable Python FastAPI + PyTorch + Ultralytics YOLOv8 + OpenCV inference & training service (Port 8000)
  - `backend/models/yolo_engine.py` — PyTorch `CBAM`, `SEBlock`, and `YoloInferenceEngine`
  - `backend/services/nms_fusion.py` — Standard NMS, Soft-NMS, Weighted Boxes Fusion
  - `backend/services/gap_detection.py` — 10-step shelf-row grouping & gap detector
  - `backend/configs/` — `yolov8_p2.yaml`, `yolov8_cbam.yaml`, `yolov8_se.yaml`, `sku110k_data.yaml`

## Running Locally
### 1. Frontend & Node Orchestrator (Port 3000)
```bash
npm install
npm test
npm run dev
```

### 2. Python FastAPI YOLOv8 Backend (Port 8000)
```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### 3. Connecting Weights & Dataset
1. Place trained Ultralytics weights (`best.pt` or `last.pt`) under `backend/weights/`.
2. Configure `SKU110K_DATASET_PATH` to point to your YOLO-converted SKU-110K directory (`images/train`, `images/val`, `labels/train`, `labels/val`).
3. Open **Settings** in SmartShelf AI and click **Test Backend Connection**. When disconnected, the UI operates explicitly in labeled Demo / Client Simulation mode without fabricating live PyTorch weights.

### 4. Docker Deployment
```bash
docker compose up --build
```
