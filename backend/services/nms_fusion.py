from typing import Dict, List
import math


def compute_iou(a: Dict, b: Dict) -> float:
    x_a = max(a["x1"], b["x1"])
    y_a = max(a["y1"], b["y1"])
    x_b = min(a["x2"], b["x2"])
    y_b = min(a["y2"], b["y2"])
    inter = max(0.0, x_b - x_a) * max(0.0, y_b - y_a)
    if inter <= 0.0:
        return 0.0
    area_a = max(1e-6, (a["x2"] - a["x1"]) * (a["y2"] - a["y1"]))
    area_b = max(1e-6, (b["x2"] - b["x1"]) * (b["y2"] - b["y1"]))
    return inter / (area_a + area_b - inter)


def standard_nms(boxes: List[Dict], conf_thresh: float, iou_thresh: float) -> List[Dict]:
    filtered = sorted(
        [dict(b) for b in boxes if b["confidence"] >= conf_thresh],
        key=lambda x: x["confidence"],
        reverse=True,
    )
    kept: List[Dict] = []
    while filtered:
        best = filtered.pop(0)
        kept.append(best)
        filtered = [b for b in filtered if compute_iou(best, b) <= iou_thresh]
    return kept


def soft_nms(
    boxes: List[Dict],
    conf_thresh: float,
    iou_thresh: float,
    sigma: float = 0.5,
) -> List[Dict]:
    pool = [dict(b) for b in boxes if b["confidence"] >= conf_thresh * 0.7]
    kept: List[Dict] = []
    while pool:
        pool.sort(key=lambda x: x["confidence"], reverse=True)
        best = pool.pop(0)
        if best["confidence"] < conf_thresh:
            break
        kept.append(best)
        for cand in pool:
            iou = compute_iou(best, cand)
            if iou > iou_thresh * 0.65:
                cand["confidence"] = round(
                    cand["confidence"] * math.exp(-(iou * iou) / sigma), 4
                )
    return [b for b in kept if b["confidence"] >= conf_thresh]


def weighted_boxes_fusion(
    boxes: List[Dict], conf_thresh: float, iou_thresh: float
) -> List[Dict]:
    sorted_boxes = sorted(
        [dict(b) for b in boxes if b["confidence"] >= conf_thresh * 0.75],
        key=lambda x: x["confidence"],
        reverse=True,
    )
    clusters: List[Dict] = []
    for box in sorted_boxes:
        best_cluster = None
        best_iou = -1.0
        for cl in clusters:
            iou = compute_iou(cl["fused"], box)
            if iou >= iou_thresh and iou > best_iou:
                best_iou = iou
                best_cluster = cl
        if best_cluster is not None:
            best_cluster["members"].append(box)
            members = best_cluster["members"]
            w_sum = sum(m["confidence"] for m in members)
            fused = dict(members[0])
            fused["x1"] = round(sum(m["x1"] * m["confidence"] for m in members) / w_sum, 4)
            fused["y1"] = round(sum(m["y1"] * m["confidence"] for m in members) / w_sum, 4)
            fused["x2"] = round(sum(m["x2"] * m["confidence"] for m in members) / w_sum, 4)
            fused["y2"] = round(sum(m["y2"] * m["confidence"] for m in members) / w_sum, 4)
            fused["confidence"] = round(
                min(0.99, w_sum / len(members) + 0.03 * (len(members) - 1)), 4
            )
            best_cluster["fused"] = fused
        else:
            clusters.append({"members": [box], "fused": dict(box)})
    return [c["fused"] for c in clusters if c["fused"]["confidence"] >= conf_thresh]


def apply_post_processing(
    boxes: List[Dict], method: str, conf_thresh: float, iou_thresh: float
) -> List[Dict]:
    if method == "standard":
        return standard_nms(boxes, conf_thresh, iou_thresh)
    if method == "soft-nms":
        return soft_nms(boxes, conf_thresh, iou_thresh)
    return weighted_boxes_fusion(boxes, conf_thresh, iou_thresh)
