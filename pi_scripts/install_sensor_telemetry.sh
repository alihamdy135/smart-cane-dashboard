#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  exec sudo bash "$0" "$@"
fi

service_user="${SUDO_USER:-}"
if [[ -z "$service_user" || "$service_user" == "root" ]]; then
  echo "Run this script with sudo from the normal Pi account (for example: sudo bash pi_scripts/install_sensor_telemetry.sh)." >&2
  exit 1
fi

user_home="$(getent passwd "$service_user" | cut -d: -f6)"
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pi_dir="$repo_dir/pi_scripts"
venv="$user_home/vl53-env"
if [[ ! -x "$venv/bin/python" ]]; then
  echo "Python environment not found at $venv. Create the vl53-env environment first." >&2
  exit 1
fi

dashboard_url="https://smart-cane-dashboard-delta.vercel.app"
read -r -p "Dashboard URL [$dashboard_url]: " entered_url
dashboard_url="${entered_url:-$dashboard_url}"
if [[ "$dashboard_url" != https://* ]]; then
  echo "Dashboard URL must start with https://" >&2
  exit 1
fi

read -r -s -p "Vercel production CANE_DEVICE_KEY: " device_key
printf '\n'
if [[ -z "$device_key" ]]; then
  echo "A device key is required." >&2
  exit 1
fi
read -r -s -p "Vercel protection bypass secret (leave blank only if protection is disabled): " bypass_key
printf '\n'

printf 'CANE_DASHBOARD_URL=%s\nCANE_DEVICE_KEY=%s\nCANE_VERCEL_BYPASS=%s\n' \
  "$dashboard_url" "$device_key" "$bypass_key" > /etc/smart-cane.env
chmod 600 /etc/smart-cane.env
unset device_key bypass_key

runuser -u "$service_user" -- "$venv/bin/python" -m pip install \
  adafruit-blinka adafruit-circuitpython-vl53l1x pyserial pynmea2

usermod -aG i2c,dialout "$service_user"
install -m 644 "$pi_dir/99-smart-cane-gps.rules" /etc/udev/rules.d/99-smart-cane-gps.rules
udevadm control --reload-rules
udevadm trigger --subsystem-match=tty --sysname-match=ttyAMA0

cat > /etc/systemd/system/smart-cane-telemetry.service <<EOF
[Unit]
Description=Smart cane distance and GPS telemetry to Vercel
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=$service_user
SupplementaryGroups=i2c dialout
WorkingDirectory=$pi_dir
EnvironmentFile=/etc/smart-cane.env
ExecStart=$venv/bin/python -u $pi_dir/cane.py --gps /dev/serial0 --telemetry-interval 10
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF
chmod 644 /etc/systemd/system/smart-cane-telemetry.service

systemctl daemon-reload
systemctl enable --now smart-cane-telemetry.service
echo "Automatic telemetry service enabled. Check it with: sudo journalctl -u smart-cane-telemetry -f"
