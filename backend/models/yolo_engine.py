import os
import time
from typing import Dict, List, Optional, Tuple

try:
    import torch
    import torch.nn as nn
except ImportError:  # Allows module inspection even before torch is installed
    torch = None
    nn = None


if nn is not None:
    class ChannelAttention(nn.Module):
        """CBAM Channel Attention Module (Woo et al., ECCV 2018)."""

        def __init__(self, in_planes: int, ratio: int = 16):
            super().__init__()
            hidden = max(1, in_planes // ratio)
            self.avg_pool = nn.AdaptiveAvgPool2d(1)
            self.max_pool = nn.AdaptiveMaxPool2d(1)
            self.shared_mlp = nn.Sequential(
                nn.Conv2d(in_planes, hidden, 1, bias=False),
                nn.ReLU(inplace=True),
                nn.Conv2d(hidden, in_planes, 1, bias=False),
            )
            self.sigmoid = nn.Sigmoid()

        def forward(self, x):
            avg_out = self.shared_mlp(self.avg_pool(x))
            max_out = self.shared_mlp(self.max_pool(x))
            return self.sigmoid(avg_out + max_out)


    class SpatialAttention(nn.Module):
        """CBAM Spatial Attention Module using 7x7 conv over pooled channels."""

        def __init__(self, kernel_size: int = 7):
            super().__init__()
            padding = kernel_size // 2
            self.conv = nn.Conv2d(2, 1, kernel_size, padding=padding, bias=False)
            self.sigmoid = nn.Sigmoid()

        def forward(self, x):
            avg_out = torch.mean(x, dim=1, keepdim=True)
            max_out, _ = torch.max(x, dim=1, keepdim=True)
            concat = torch.cat([avg_out, max_out], dim=1)
            return self.sigmoid(self.conv(concat))


    class CBAM(nn.Module):
        """Sequential Channel + Spatial Attention Block."""

        def __init__(self, c1: int, ratio: int = 16, kernel_size: int = 7):
            super().__init__()
            self.ca = ChannelAttention(c1, ratio)
            self.sa = SpatialAttention(kernel_size)

        def forward(self, x):
            x = x * self.ca(x)
            x = x * self.sa(x)
            return x


    class SEBlock(nn.Module):
        """Squeeze-and-Excitation Channel Recalibration (Hu et al., CVPR 2018)."""

        def __init__(self, c1: int, reduction: int = 16):
            super().__init__()
            hidden = max(1, c1 // reduction)
            self.squeeze = nn.AdaptiveAvgPool2d(1)
            self.excitation = nn.Sequential(
                nn.Conv2d(c1, hidden, 1, bias=True),
                nn.ReLU(inplace=True),
                nn.Conv2d(hidden, c1, 1, bias=True),
                nn.Sigmoid(),
            )

        def forward(self, x):
            scale = self.excitation(self.squeeze(x))
            return x * scale


    class CoordAtt(nn.Module):
        """Coordinate Attention (Hou et al., CVPR 2021) for horizontal shelf-row & vertical SKU edge localization."""

        def __init__(self, inp: int, oup: int = None, reduction: int = 32):
            super().__init__()
            oup = oup or inp
            self.pool_h = nn.AdaptiveAvgPool2d((None, 1))
            self.pool_w = nn.AdaptiveAvgPool2d((1, None))
            mip = max(8, inp // reduction)
            self.conv1 = nn.Conv2d(inp, mip, kernel_size=1, stride=1, padding=0)
            self.bn1 = nn.BatchNorm2d(mip)
            self.act = nn.Hardswish()
            self.conv_h = nn.Conv2d(mip, oup, kernel_size=1, stride=1, padding=0)
            self.conv_w = nn.Conv2d(mip, oup, kernel_size=1, stride=1, padding=0)

        def forward(self, x):
            identity = x
            _, _, h, w = x.size()
            x_h = self.pool_h(x)
            x_w = self.pool_w(x).permute(0, 1, 3, 2)
            y = torch.cat([x_h, x_w], dim=2)
            y = self.act(self.bn1(self.conv1(y)))
            x_h, x_w = torch.split(y, [h, w], dim=2)
            x_w = x_w.permute(0, 1, 3, 2)
            a_h = self.conv_h(x_h).sigmoid()
            a_w = self.conv_w(x_w).sigmoid()
            return identity * a_w * a_h


class YoloInferenceEngine:
    """Manages Ultralytics YOLOv8 baseline, P2, CBAM, SE, and CoordAtt weights."""

    def __init__(self):
        self.model = None
        self.loaded_architecture: Optional[str] = None
        self.loaded_weights: Optional[str] = None

    def register_custom_modules(self):
        if nn is None:
            return
        try:
            import ultralytics.nn.modules as u_modules
            import ultralytics.nn.tasks as u_tasks

            for name, cls in [("CBAM", CBAM), ("SEBlock", SEBlock), ("CoordAtt", CoordAtt)]:
                setattr(u_modules, name, cls)
                setattr(u_tasks, name, cls)
        except ImportError:
            pass

    def load_weights(self, architecture: str, weights_path: str) -> Dict[str, object]:
        if not os.path.exists(weights_path):
            raise FileNotFoundError(
                f"Weight file not found at '{weights_path}'. Train or place best.pt/last.pt first."
            )
        from ultralytics import YOLO

        self.register_custom_modules()
        self.model = YOLO(weights_path)
        self.loaded_architecture = architecture
        self.loaded_weights = weights_path
        return {
            "loaded": True,
            "architecture": architecture,
            "weights_path": weights_path,
        }

    def predict(
        self,
        image_bgr,
        conf: float = 0.45,
        iou: float = 0.45,
        imgsz: int = 640,
    ) -> Tuple[List[Dict], float]:
        if self.model is None:
            raise RuntimeError("No YOLOv8 weights loaded. Call /api/models/load first.")

        h, w = image_bgr.shape[:2]
        t0 = time.perf_counter()
        results = self.model.predict(
            source=image_bgr,
            conf=max(0.15, conf * 0.75),  # Keep candidates for Soft-NMS / WBF
            iou=0.85,
            imgsz=imgsz,
            verbose=False,
        )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0

        boxes_out: List[Dict] = []
        if results and results[0].boxes is not None:
            names = results[0].names or {}
            xyxy = results[0].boxes.xyxy.cpu().numpy()
            confs = results[0].boxes.conf.cpu().numpy()
            clss = results[0].boxes.cls.cpu().numpy()
            for idx, (coords, score, cls_id) in enumerate(zip(xyxy, confs, clss)):
                x1, y1, x2, y2 = coords
                cls_name = str(names.get(int(cls_id), "shelf_product"))
                boxes_out.append(
                    {
                        "id": f"yolo-{idx + 1}",
                        "x1": round(float(max(0.0, min(1.0, x1 / w))), 4),
                        "y1": round(float(max(0.0, min(1.0, y1 / h))), 4),
                        "x2": round(float(max(0.0, min(1.0, x2 / w))), 4),
                        "y2": round(float(max(0.0, min(1.0, y2 / h))), 4),
                        "label": cls_name,
                        "category": cls_name,
                        "confidence": round(float(score), 4),
                    }
                )
        return boxes_out, round(elapsed_ms, 2)
