from statistics import median
from typing import Dict, List, Optional, Tuple


def _y_overlap(a: Dict, b: Dict) -> float:
    inter = max(0.0, min(a["y2"], b["y2"]) - max(a["y1"], b["y1"]))
    min_h = max(1e-6, min(a["y2"] - a["y1"], b["y2"] - b["y1"]))
    return inter / min_h


def detect_shelf_gaps(
    boxes: List[Dict],
    image_width: int,
    image_height: int,
    min_gap_width_ratio: float = 1.05,
    min_gap_px: int = 28,
    confirmed_rows: Optional[List[int]] = None,
) -> Tuple[List[Dict], List[Dict]]:
    confirmed_set = set(confirmed_rows or [])
    active = [dict(b) for b in boxes if b["x2"] > b["x1"] and b["y2"] > b["y1"]]
    if not active:
        return [], []

    sorted_y = sorted(active, key=lambda b: (b["y1"] + b["y2"]) / 2.0)
    buckets: List[Dict] = []

    for box in sorted_y:
        cy = (box["y1"] + box["y2"]) / 2.0
        bh = box["y2"] - box["y1"]
        best_bucket = None
        best_score = -1.0
        for bucket in buckets:
            avg_y = bucket["y_sum"] / len(bucket["boxes"])
            ref = bucket["boxes"][0]
            rh = ref["y2"] - ref["y1"]
            diff = abs(cy - avg_y)
            ov = _y_overlap(box, ref)
            if diff <= max(bh, rh) * 0.58 or ov >= 0.38:
                score = ov - diff
                if score > best_score:
                    best_score = score
                    best_bucket = bucket
        if best_bucket is not None:
            best_bucket["boxes"].append(box)
            best_bucket["y_sum"] += cy
        else:
            buckets.append({"boxes": [box], "y_sum": cy})

    buckets.sort(key=lambda b: b["y_sum"] / len(b["boxes"]))
    gaps: List[Dict] = []

    for r_idx, bucket in enumerate(buckets, start=1):
        row_boxes = sorted(bucket["boxes"], key=lambda b: b["x1"])
        for b in row_boxes:
            b["shelfRow"] = r_idx
            b["isLowConfidence"] = b["confidence"] < 0.55

        y_min = min(b["y1"] for b in row_boxes)
        y_max = max(b["y2"] for b in row_boxes)
        widths = [b["x2"] - b["x1"] for b in row_boxes]
        med_w = median(widths)
        spacings = [
            row_boxes[i + 1]["x1"] - row_boxes[i]["x2"]
            for i in range(len(row_boxes) - 1)
            if row_boxes[i + 1]["x1"] - row_boxes[i]["x2"] >= 0
        ]
        med_space = median(spacings) if spacings else 0.008
        thresh_norm = max(min_gap_px / max(1, image_width), med_w * min_gap_width_ratio)

        for i in range(len(row_boxes) - 1):
            left_b, right_b = row_boxes[i], row_boxes[i + 1]
            gap_w = right_b["x1"] - left_b["x2"]
            gap_px = round(gap_w * image_width)
            if gap_w < thresh_norm or gap_px < min_gap_px:
                continue

            avg_conf = (left_b["confidence"] + right_b["confidence"]) / 2.0
            ratio = gap_w / max(0.015, med_w)
            est_units = max(1, round(gap_w / max(0.02, med_w + min(med_space, 0.02))))

            if r_idx in confirmed_set and ratio >= 1.25:
                classification = "Confirmed Out-of-Stock"
                severity = "critical"
            elif ratio >= 1.55 and avg_conf >= 0.72 and len(row_boxes) >= 3:
                classification = "Possible Out-of-Stock Location"
                severity = "critical"
            elif avg_conf >= 0.60:
                classification = "Potential Empty Shelf Space"
                severity = "warning"
            else:
                classification = "Uncertain Shelf Gap"
                severity = "info"

            score = min(
                0.97,
                max(0.35, (0.48 + min(0.32, (ratio - 0.8) * 0.14) + avg_conf * 0.18)),
            )

            gaps.append(
                {
                    "id": f"gap-r{r_idx}-{len(gaps) + 1}",
                    "rowIndex": r_idx,
                    "x1": round(left_b["x2"], 4),
                    "y1": round(max(0.0, y_min + (y_max - y_min) * 0.05), 4),
                    "x2": round(right_b["x1"], 4),
                    "y2": round(min(1.0, y_max - (y_max - y_min) * 0.05), 4),
                    "gapWidthNorm": round(gap_w, 4),
                    "gapWidthPx": gap_px,
                    "expectedSpacingPx": round(med_space * image_width),
                    "estimatedMissingUnits": est_units,
                    "adjacentLeftLabel": left_b.get("category"),
                    "adjacentRightLabel": right_b.get("category"),
                    "confidence": round(score, 2),
                    "classification": classification,
                    "severity": severity,
                    "rationale": f"Horizontal span {gap_px}px ({ratio:.1f}x median width) in Row {r_idx}.",
                }
            )

    return active, gaps
