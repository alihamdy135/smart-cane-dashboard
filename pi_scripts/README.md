# Raspberry Pi scripts

Python edge runtime and setup assets for the Smart Cane prototype are in this folder.

- `cane.py`: combines sensing, camera inference, local feedback, and optional telemetry.
- `detector.py` and `person_presence.py`: model inference helpers.
- `install_sensor_telemetry.sh`: configures the telemetry service and prompts for keys without echoing them.
- `cane.service`: example systemd unit; edit its account and absolute paths for the Pi installation.
- `smart-cane.env.example`: names of configuration values only; it contains no real secrets.
- `DEPLOYMENT.md`: hardware setup and operating instructions.

Read the deployment guide before wiring hardware or enabling the service. Never commit real device keys, Vercel bypass secrets, or database credentials.
