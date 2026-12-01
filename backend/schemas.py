from typing import List, Optional, Literal
from pydantic import BaseModel, Field


class BoundingBoxSchema(BaseModel):
    id: str
    x1: float = Field(..., ge=0.0, le=1.0)
    y1: float = Field(..., ge=0.0, le=1.0)
    x2: float = Field(..., ge=0.0, le=1.0)
    y2: float = Field(..., ge=0.0, le=1.0)
    label: str = "shelf_product"
    category: str = "Product"
    confidence: float = Field(..., ge=0.0, le=1.0)
    shelfRow: Optional[int] = None
    isLowConfidence: Optional[bool] = False
    isOverlapping: Optional[bool] = False


class ShelfGapSchema(BaseModel):
    id: str
    rowIndex: int
    x1: float
    y1: float
    x2: float
    y2: float
    gapWidthNorm: float
    gapWidthPx: int
    expectedSpacingPx: int
    estimatedMissingUnits: int
    adjacentLeftLabel: Optional[str] = None
    adjacentRightLabel: Optional[str] = None
    confidence: float
    classification: Literal[
        "Potential Empty Shelf Space",
        "Possible Out-of-Stock Location",
        "Confirmed Out-of-Stock",
        "Uncertain Shelf Gap",
    ]
    severity: Literal["critical", "warning", "info"]
    rationale: str


class DetectionResponse(BaseModel):
    image_name: str
    image_width: int
    image_height: int
    model_used: str
    nms_method: str
    processing_time_ms: float
    detections: List[BoundingBoxSchema]
    gaps: List[ShelfGapSchema]
    weights_loaded: bool


class LoadModelRequest(BaseModel):
    architecture: Literal[
        "yolov8-baseline",
        "yolov8-p2",
        "yolov8-cbam",
        "yolov8-se",
        "smartshelf-integrated",
    ]
    weights_path: str = "weights/best.pt"


class TrainingRequest(BaseModel):
    architecture: str = "yolov8-p2"
    dataset_yaml: str = "configs/sku110k_data.yaml"
    epochs: int = Field(default=50, ge=1, le=500)
    batch_size: int = Field(default=16, ge=1, le=128)
    imgsz: int = Field(default=640, ge=320, le=1280)
    lr0: float = Field(default=0.01, gt=0.0, le=0.5)
    optimizer: Literal["SGD", "AdamW", "Adam"] = "AdamW"
    device: str = "0"


class DatasetValidationRequest(BaseModel):
    format: Literal["yolo", "sku110k-csv", "data-yaml"]
    content: str
