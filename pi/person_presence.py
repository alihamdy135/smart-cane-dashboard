"""Person-presence inference for a single BGR camera frame."""
import json
from pathlib import Path

import cv2
import numpy as np


class PersonPresence:
    def __init__(self, bundle: Path):
        model = json.loads((bundle / "model.json").read_text())
        self.size = int(model["size"])
        self.person_column = 4 + model["labels"].index("person")
        self.net = cv2.dnn.readNetFromONNX(str(bundle / "cane.onnx"))

    def score(self, frame):
        height, width = frame.shape[:2]
        scale = min(self.size / height, self.size / width)
        resized = cv2.resize(frame, (round(width * scale), round(height * scale)))
        left = (self.size - resized.shape[1]) // 2
        top = (self.size - resized.shape[0]) // 2
        canvas = np.full((self.size, self.size, 3), 114, dtype=np.uint8)
        canvas[top:top + resized.shape[0], left:left + resized.shape[1]] = resized
        self.net.setInput(cv2.dnn.blobFromImage(canvas, 1 / 255.0, swapRB=True))
        return float(self.net.forward()[0, self.person_column].max())


def main():
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    parser.add_argument("--bundle", type=Path, default=Path(__file__).resolve().parent)
    args = parser.parse_args()
    config = json.loads((args.bundle / "person_presence_config.json").read_text())
    frame = cv2.imread(str(args.image))
    if frame is None:
        parser.error(f"Cannot load image {args.image}")
    score = PersonPresence(args.bundle).score(frame)
    threshold = config["threshold"]
    print(json.dumps({"person_present": score >= threshold, "person_score": score,
                      "threshold": threshold}))


if __name__ == "__main__":
    main()
