/home/alihamdi/.bash_profile: line 13: /home/alihamdi/.cargo/env: No such file or directory
# Cane Monitor dashboard

The Next.js dashboard shows the cane's obstacle range, range alert, latest USB camera frame, frame-aligned object detections, inference latency and result age, GPS and route status, plus audio and voice feedback. Demo mode uses simulated telemetry. Live mode stores incoming snapshots in MongoDB and displays the latest six. Each snapshot expires after seven days. The Raspberry Pi 2 camera test measured about 30 seconds for one inference, so its object detection is delayed and must not be treated as real-time guidance.

## Local development

1. Start MongoDB or use an existing MongoDB Atlas cluster.
2. Copy `.env.example` to `.env.local` and set the connection string and two different random bearer keys.
3. Run `npm ci` and `npm run dev` using Node.js 22 or 24. Open [localhost:3000](http://localhost:3000).

The server creates its collection and indexes on first use. The device sends `POST /api/telemetry` with the device key. The dashboard reads `GET /api/telemetry` with the viewer key. The API accepts the existing Pi payload and the browser keeps its viewer key in memory. Snapshots contain normalized detection boxes and a route summary. Camera frames, microphone audio, and precise coordinates stay on the device.

## Vercel

Import the GitHub repository as a Next.js project with `dashboard` as the root directory. Set `MONGODB_URI`, optional `MONGODB_DB`, `CANE_DEVICE_KEY`, and `CANE_VIEWER_KEY` as server-side environment variables for production. Attach your database and check that the deployment can reach it. Redeploy after adding the variables. Set the Pi's `CANE_DASHBOARD_URL` to that deployment's HTTPS URL.

See [the Pi deployment guide](../Raspberry_Pi_Deployment.md) for bench and hardware tests.
