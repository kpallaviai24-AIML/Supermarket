from typing import Dict, List


def validate_annotations(fmt: str, content: str) -> Dict:
    lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
    issues: List[Dict] = []
    valid = 0

    if fmt == "yolo":
        for idx, line in enumerate(lines, start=1):
            parts = line.split()
            if len(parts) != 5:
                issues.append({"severity": "error", "line": idx, "message": f"Expected 5 tokens, got {len(parts)}"})
                continue
            try:
                cls_id = int(parts[0])
                cx, cy, w, h = map(float, parts[1:])
                if cls_id < 0 or not (0 <= cx <= 1 and 0 <= cy <= 1 and 0 < w <= 1 and 0 < h <= 1):
                    issues.append({"severity": "error", "line": idx, "message": "Coordinates out of normalized [0,1] bounds"})
                else:
                    valid += 1
            except ValueError:
                issues.append({"severity": "error", "line": idx, "message": "Non-numeric annotation values"})
    elif fmt == "sku110k-csv":
        start = 1 if lines and "x1" in lines[0].lower() else 0
        for idx, line in enumerate(lines[start:], start=start + 1):
            cols = [c.strip() for c in line.split(",")]
            if len(cols) < 8:
                issues.append({"severity": "error", "line": idx, "message": "Expected 8 SKU-110K CSV columns"})
                continue
            try:
                x1, y1, x2, y2, w, h = map(float, [cols[1], cols[2], cols[3], cols[4], cols[6], cols[7]])
                if x2 <= x1 or y2 <= y1 or x1 < 0 or y1 < 0 or x2 > w or y2 > h:
                    issues.append({"severity": "error", "line": idx, "message": "Invalid bounding box geometry"})
                else:
                    valid += 1
            except ValueError:
                issues.append({"severity": "error", "line": idx, "message": "Non-numeric CSV coordinates"})
    else:
        has_train = any(ln.startswith("train:") for ln in lines)
        has_val = any(ln.startswith("val:") for ln in lines)
        if not has_train:
            issues.append({"severity": "error", "message": "Missing train: split path"})
        if not has_val:
            issues.append({"severity": "error", "message": "Missing val: split path"})
        valid = int(has_train) + int(has_val)

    return {
        "format": fmt,
        "totalRecords": len(lines),
        "validRecords": valid,
        "issues": issues,
        "passed": all(i["severity"] != "error" for i in issues) and valid > 0,
    }
