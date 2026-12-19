# Smart Cane Prototype

A Raspberry Pi 2 Model B prototype that combines on-device camera inference, distance sensing, GPS, and headset audio. The Pi can report device snapshots to a web dashboard, whose API stores telemetry in MongoDB and displays recent status.

The system is a research prototype. The current camera inference is slow on Raspberry Pi 2B, and the distance sensor has a narrow field of view. Do not rely on it as a mobility aid or safety device.

## Project folders

| Folder | Contents |
| --- | --- |
| [`model_training/`](model_training/README.md) | COCO training/evaluation notebook, dataset helper scripts, research reports and saved results. |
| [`pi_scripts/`](pi_scripts/DEPLOYMENT.md) | Python Raspberry Pi code, systemd services, setup scripts, and the deployment guide. |
| [`backend_frontend/dashboard/`](backend_frontend/dashboard/README.md) | Next.js frontend and telemetry API, backed by MongoDB. The website backend is JavaScript/Next.js; there is no separate Python web server in this repository. |

## Run the dashboard locally

1. Install Node.js 22 or 24 and start MongoDB or prepare a MongoDB Atlas database.
2. Open `backend_frontend/dashboard/`, copy `.env.example` to `.env.local`, and set the database URI and distinct device/viewer keys.
3. Run:

```bash
cd backend_frontend/dashboard
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Keep real credentials out of Git.

## Train or evaluate the camera model

Read [the model training guide](model_training/README.md). It explains the notebook, COCO data setup, outputs, and the recorded evaluation results.

## Set up the Raspberry Pi

Follow the [Pi deployment guide](pi_scripts/DEPLOYMENT.md). It covers camera, VL53L1X distance sensor, NEO-6M GPS, headset audio, local tests, and optional Vercel telemetry.

## Data and credentials

Large datasets, trained model weights, and secrets are not included. Use the example environment files as templates and create your own keys in the deployment environment. Never commit actual device keys, viewer keys, database credentials, or provider tokens.

## Current implementation notes

- Object detection, ranging, GPS, and voice interaction run on the Pi.
- The dashboard receives authenticated device telemetry over HTTPS and reads stored history from MongoDB.
- Telemetry and snapshots are useful for development and review; inference latency and limited sensor coverage need further validation before real-world use.
- The GitHub repository is public. The Vercel project is configured to build from `backend_frontend/dashboard`.
