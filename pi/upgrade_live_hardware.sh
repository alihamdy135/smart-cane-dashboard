#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  exec sudo bash "$0" "$@"
fi

service_user="${SUDO_USER:?Run this with sudo from the Pi user account}"
pi_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
user_home="$(getent passwd "$service_user" | cut -d: -f6)"
venv="$user_home/vl53-env"
model_dir="$user_home/smart-cane-model"

if [[ ! -s /etc/smart-cane.env || ! -x "$venv/bin/python" ]]; then
  echo "Install basic sensor telemetry before applying the hardware upgrade." >&2
  exit 1
fi
if [[ ! -s "$model_dir/model.json" || ! -s "$model_dir/cane.onnx" ]]; then
  echo "Copy model.json and cane.onnx to $model_dir first." >&2
  exit 1
fi

apt-get update
apt-get install -y --no-install-recommends python3-opencv espeak-ng alsa-utils
runuser -u "$service_user" -- "$venv/bin/python" -c 'import cv2, serial, pynmea2, adafruit_vl53l1x'
usermod -aG i2c,dialout,video,audio "$service_user"

install -d /etc/systemd/system/smart-cane-telemetry.service.d
cat > /etc/systemd/system/smart-cane-telemetry.service.d/live-hardware.conf <<CONFIG
[Service]
SupplementaryGroups=i2c dialout video audio
WorkingDirectory=$pi_dir
ExecStart=
ExecStart=$venv/bin/python -u $pi_dir/cane.py --gps /dev/serial0 --camera-device /dev/video0 --bundle $model_dir --speak --no-button --playback-device plughw:CARD=Headphones,DEV=0 --telemetry-interval 5
CONFIG

systemctl daemon-reload
systemctl enable smart-cane-telemetry.service
systemctl restart smart-cane-telemetry.service
