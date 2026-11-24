# Smart Cane — results and deployment

Live dashboard: https://smart-cane-dashboard-delta.vercel.app/

## Combined model results

| Evaluation task | Held-out result | Target status |
| --- | --- | --- |
| COCO 80-class object detection | mAP@0.50 51.35%; mAP@0.50:0.95 36.47% on 4,500 images | 85% mAP target not reached |
| Binary person presence | Accuracy 94.70%; error 5.30% on 1,000 images | 85% accuracy target reached |

The binary dataset is derived from COCO 2017 annotations. A frame is labeled present if it contains a person annotation, including crowd annotations. A 500-image tuning split selected resolution and threshold; the 1,000-image holdout was disjoint from tuning; 3,500 remaining frames are marked unused. Model 2 applies a threshold to the pretrained YOLOv8n person score; it is not a separately trained neural network. The accuracy applies only to the binary person-presence task, not obstacle detection.

The combined report and both task-specific reports are included in [`Smart_Cane_Final_Results.zip`](Smart_Cane_Final_Results.zip), alongside CSV metrics/predictions, standard-color Matplotlib figures, the figure notebook, and the binary label manifest. Reports use monochrome text and tables with original-color charts. The full local project folder also contains COCO images and ONNX files; those large data/model files are not in this results archive.

## Additional holdout metrics

Person-presence: balanced accuracy 94.59%, precision 94.80%, recall 95.66%, specificity 93.51%, NPV 94.57%, F1 95.23%, F2 95.49%, ROC AUC 98.75%, average precision 99.08%, MCC 0.8927, Cohen's kappa 0.8927, and a 95% Wilson accuracy interval of 93.13%–95.93%.

The saved detector export contains per-class AP for seven priority categories; individual AP for the remaining 73 categories was not preserved. The project does not claim Raspberry Pi 2B performance or validated mobility safety.

## Source and setup

The repository contains the Next.js/MongoDB dashboard and Raspberry Pi inference code. Run the dashboard with `cd dashboard && npm install && npm run dev`. Configure MongoDB and device/viewer secrets from `dashboard/.env.example` locally. `research/cloud_models.env.example` has blank placeholders for two provider keys because the providers have not yet been selected. Never commit real API keys.
