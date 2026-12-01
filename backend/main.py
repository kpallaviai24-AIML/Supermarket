import os
import threading
from typing import Dict
import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from models.yolo_engine import YoloInferenceEngine
from schemas import (
    DatasetValidationRequest,
    DetectionResponse,
    LoadModelRequest,
    TrainingRequest,
)
from services.dataset_validator import validate_annotations
from services.gap_detection import detect_shelf_gaps
from services.nms_fusion import apply_post_processing

app = FastAPI(
    title="SmartShelf AI Inference & Training API",
    version="1.0.0",
    description="FastAPI + PyTorch + Ultralytics YOLOv8 backend for SmartShelf AI.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

engine = YoloInferenceEngine()
training_state: Dict[str, object] = {
    "running": False,
    "progress": 0,
    "status": "idle",
    "logs": [],
}


@app.get("/health")
def health_check():
    dataset_path = os.getenv("SKU110K_DATASET_PATH", "/datasets/sku110k")
    return {
        "status": "ok",
        "service": "smartshelf-fastapi",
        "model_loaded": engine.model is not None,
        "loaded_model": engine.loaded_architecture,
        "weights_file": engine.loaded_weights,
        "dataset_available": os.path.exists(dataset_path),
        "message": (
            f"Loaded {engine.loaded_architecture} ({engine.loaded_weights})"
            if engine.model is not None
            else "FastAPI connected. Load trained best.pt/last.pt weights via /api/models/load."
        ),
    }


@app.post("/api/models/load")
def load_model(req: LoadModelRequest):
    try:
        return engine.load_weights(req.architecture, req.weights_path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/detect", response_model=DetectionResponse)
async def detect_products(
    file: UploadFile = File(...),
    model_id: str = Form("smartshelf-integrated"),
    nms_method: str = Form("soft-nms"),
    conf: float = Form(0.45),
    iou: float = Form(0.45),
    imgsz: int = Form(640),
):
    raw_bytes = await file.read()
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    image_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if image_bgr is None:
        raise HTTPException(status_code=400, detail="Invalid or unreadable image file.")

    h, w = image_bgr.shape[:2]
    if engine.model is None:
        raise HTTPException(
            status_code=503,
            detail="Model weights not loaded. Load best.pt or last.pt via /api/models/load before running inference.",
        )

    raw_boxes, elapsed_ms = engine.predict(image_bgr, conf=conf, iou=iou, imgsz=imgsz)
    refined_boxes = apply_post_processing(raw_boxes, nms_method, conf, iou)
    annotated_boxes, gaps = detect_shelf_gaps(refined_boxes, w, h)

    return DetectionResponse(
        image_name=file.filename or "uploaded_shelf.jpg",
        image_width=w,
        image_height=h,
        model_used=engine.loaded_architecture or model_id,
        nms_method=nms_method,
        processing_time_ms=elapsed_ms,
        detections=annotated_boxes,
        gaps=gaps,
        weights_loaded=True,
    )


@app.post("/api/dataset/validate")
def validate_dataset(req: DatasetValidationRequest):
    return validate_annotations(req.format, req.content)


@app.post("/api/train/start")
def start_training(req: TrainingRequest):
    if training_state["running"]:
        raise HTTPException(status_code=409, detail="A training job is already active.")

    def _run_yolo_train():
        training_state["running"] = True
        training_state["status"] = "running"
        training_state["logs"] = [f"Starting {req.architecture} training on {req.dataset_yaml}..."]
        try:
            from ultralytics import YOLO

            engine.register_custom_modules()
            cfg_map = {
                "yolov8-baseline": "yolov8s.pt",
                "yolov8-p2": "configs/yolov8_p2.yaml",
                "yolov8-cbam": "configs/yolov8_cbam.yaml",
                "yolov8-se": "configs/yolov8_se.yaml",
            }
            model_target = cfg_map.get(req.architecture, "yolov8s.pt")
            model = YOLO(model_target)
            model.train(
                data=req.dataset_yaml,
                epochs=req.epochs,
                batch=req.batch_size,
                imgsz=req.imgsz,
                lr0=req.lr0,
                optimizer=req.optimizer,
                device=req.device,
            )
            training_state["status"] = "completed"
            training_state["logs"].append("Training completed successfully. Weights saved under runs/detect/train/weights/.")
        except Exception as exc:
            training_state["status"] = "failed"
            training_state["logs"].append(f"Training error: {exc}")
        finally:
            training_state["running"] = False

    threading.Thread(target=_run_yolo_train, daemon=True).start()
    return {"started": True, "config": req.model_dump()}


@app.get("/api/train/status")
def get_training_status():
    return training_state
