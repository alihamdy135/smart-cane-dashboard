# Smart Cane

Smart cane prototype for Raspberry Pi 2 Model B. The Pi runs object detection and reports range, GPS fix, route progress, and feedback states to a Next.js and MongoDB dashboard. Range-triggered vibration runs locally.

- [Camera benchmark notebook](Smart_Cane_Kaggle.ipynb) and [local setup](#camera-benchmark)
- [Next.js and MongoDB setup](dashboard/README.md)
- [Raspberry Pi deployment guide](Raspberry_Pi_Deployment.md)

## Camera benchmark

From this directory, use Python 3.11 or 3.12 and run:

```bash
python3 scripts/install_coco.py
python3.12 -m venv .venv
.venv/bin/python -m pip install -r scripts/requirements-notebook.txt
mkdir -p runs
.venv/bin/jupyter nbconvert --execute --to notebook --ExecutePreprocessor.timeout=-1 --output-dir=runs Smart_Cane_Kaggle.ipynb
```

The installer uses COCO 2017 validation images and annotations. If the download must be staged manually, place `val2017.zip` and `annotations_trainval2017.zip` in `datasets/coco2017/` before running the installer. Use `--train` and set `CANE_FINE_TUNE=1` to include fine-tuning. The notebook also supports a mounted COCO 2017 Kaggle input.

The acceptance metric is 85% held-out mAP@0.50. The notebook reports the measured result and produces a sample camera prediction, a marked-up image and an ONNX bundle for Pi testing. A passing benchmark is independent of the real-world Pi test.
