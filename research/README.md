# Smart Cane — results and deployment

Live dashboard: https://smart-cane-dashboard-delta.vercel.app/

## Two evaluated tasks

| Model task | Holdout result | Meaning |
| --- | --- | --- |
| COCO 80-class object detection | mAP@0.50 51.35%; mAP@0.50:0.95 36.47% on 4,500 images | Detection benchmark; the requested 85% AP50 target was not reached. |
| Binary person presence | Accuracy 94.70%; error rate 5.30% on 1,000 images | Image-level person present/absent classification using the YOLO person score at threshold 0.15. This is not object-detection accuracy. |

The full local folder `Final_Results_Package/` contains the COCO image dataset, both model exports, results CSVs, colored figures, the Jupyter figure notebook, and both full reports. This repository stores the source and a downloadable results archive; the COCO images and ONNX weights are not tracked here due to size. The benchmark does not establish real-world obstacle avoidance or Raspberry Pi 2B performance.

## Download results

Download [`Smart_Cane_Final_Results.zip`](Smart_Cane_Final_Results.zip) for CSV outputs, standard-color Matplotlib figures, the plotting notebook, and both reports. Reports use black-and-white text/tables while embedding the original-color charts.

## Run the dashboard

`cd dashboard && npm install && npm run dev`. Configure MongoDB and dashboard device/viewer credentials using `dashboard/.env.example` locally.

## Optional cloud API keys

The two cloud providers have not been selected. `cloud_models.env.example` includes empty placeholders only. Copy it to a local `.env`, choose providers, then fill in the keys privately. Never commit real keys.

Class-level result availability: the saved detector run includes AP values for seven priority classes. The remaining 73 class-specific AP values were not exported; the aggregate mAP still covers the full 80-class COCO evaluation.
