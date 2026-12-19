"""YOLOv8 raw ONNX inference shared by Kaggle and Raspberry Pi."""
import json
import time
from pathlib import Path

import cv2
import numpy as np


class Detector:
    def __init__(self, bundle):
        bundle = Path(bundle)
        config = json.loads((bundle / "model.json").read_text())
        if config["contract"] != "yolov8-cxcywh-v1":
            raise ValueError("Unsupported detector export")
        self.names = config["labels"]
        self.size = int(config["size"])
        self.confidence = float(config["confidence"])
        self.iou = float(config["iou"])
        self.net = cv2.dnn.readNetFromONNX(str(bundle / "cane.onnx"))
        self.net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
        self.net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)

    def predict(self, frame):
        """Receive an HWC BGR uint8 image. Return normalized xyxy boxes and elapsed ms."""
        start = time.monotonic()
        height, width = frame.shape[:2]
        gain = min(self.size / height, self.size / width)
        resized_width, resized_height = round(width * gain), round(height * gain)
        resized = cv2.resize(frame, (resized_width, resized_height))
        left = (self.size - resized_width) // 2
        top = (self.size - resized_height) // 2
        canvas = np.full((self.size, self.size, 3), 114, dtype=np.uint8)
        canvas[top:top + resized_height, left:left + resized_width] = resized
        blob = cv2.dnn.blobFromImage(canvas, 1 / 255.0, swapRB=True)
        self.net.setInput(blob)
        output = self.net.forward()
        if output.ndim != 3 or output.shape[0] != 1 or output.shape[1] != 4 + len(self.names):
            raise ValueError(f"Unexpected model output shape: {output.shape}")

        rows = output[0].T
        categories = np.argmax(rows[:, 4:], axis=1)
        scores = rows[np.arange(len(rows)), categories + 4]
        keep = scores >= self.confidence
        rows, categories, scores = rows[keep], categories[keep], scores[keep]
        detections = []
        for category in np.unique(categories):
            select = categories == category
            coordinates = rows[select, :4].copy()
            coordinates[:, :2] -= coordinates[:, 2:] / 2
            category_scores = scores[select]
            picks = cv2.dnn.NMSBoxes(coordinates.tolist(), category_scores.tolist(), self.confidence, self.iou)
            for index in np.asarray(picks, dtype=int).reshape(-1):
                x, y, w, h = coordinates[index]
                box = np.clip([(x - left) / (gain * width), (y - top) / (gain * height),
                               (x + w - left) / (gain * width), (y + h - top) / (gain * height)], 0, 1)
                if box[0] < box[2] and box[1] < box[3]:
                    detections.append({
                        "label": self.names[int(category)],
                        "confidence": float(category_scores[index]),
                        "box": box.tolist(),
                    })
        detections.sort(key=lambda item: item["confidence"], reverse=True)
        return detections[:8], round((time.monotonic() - start) * 1000, 1)
