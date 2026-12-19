# Model training and evaluation

This folder contains the camera model notebook and its supporting files.

## Files

- `Smart_Cane_Kaggle.ipynb`: COCO object-detection training/evaluation workflow and Pi bundle export.
- `support_scripts/`: COCO setup helper and notebook dependencies.
- `research/`: result summaries and environment-variable examples.
- `Final_Results_Package/`: archived final report package retained from the earlier project layout.

## Run the notebook locally

Use Python 3.11 or 3.12. From this folder:

```bash
python3 support_scripts/install_coco.py
python3 -m venv .venv
.venv/bin/python -m pip install -r support_scripts/requirements-notebook.txt
mkdir -p runs
.venv/bin/jupyter nbconvert --execute --to notebook \
  --ExecutePreprocessor.timeout=-1 --output-dir=runs Smart_Cane_Kaggle.ipynb
```

The notebook can also run in Kaggle when the required COCO 2017 data is attached. Dataset images and trained weights are not committed to this repository. Review notebook cells for dataset paths and export settings before running.

## Recorded evaluation

The included research summary records COCO object detection mAP@0.50 of 51.35% and mAP@0.50:0.95 of 36.47% on a 4,500-image evaluation, and binary person-presence accuracy of 94.70% on a separate 1,000-image holdout. The person-presence result is a thresholded pretrained detector score; it is not the object detector's mAP and must not be presented as obstacle-detection accuracy. See [research results](research/README.md) for the split details and limitations.
