# Smart Cane | Raspberry Pi 2 Model B deployment

This guide covers the Raspberry Pi runtime. Configure the web dashboard using [the Next.js and MongoDB setup](../backend_frontend/dashboard/README.md).

## Inputs and outputs

| Input | Processing | Output |
| --- | --- | --- |
| USB UVC camera, 640 × 480 frame | Capture from the selected V4L2 device (tested as `/dev/video0`) and run the ONNX detector on the Pi | Latest camera frame plus a separately displayed, frame-aligned analyzed image with labels, confidence, boxes, inference time and result age |
| VL53L1X ToF over I²C | Read valid centimeters and compare with configurable demo thresholds | Clear/caution/stop/unknown range state and optional spoken warning through the headset; tactile actuator/driver excluded |
| NEO-6M over UART | Validate NMEA RMC checksum and fix. Optionally query a walking-route endpoint for a configured destination | GPS fix state, distance remaining and estimated time to arrival |
| USB headset microphone and push-to-talk button | Capture audio through the USB audio interface and recognize a small English command vocabulary with Vosk | Headset reads distance, recognized objects or navigation status |
| Device snapshot | Send JSON over outbound HTTPS to a Vercel API that stores authorized snapshots in MongoDB | Dashboard polls every three seconds and flags device updates older than 55 seconds |

```mermaid
flowchart TD
  C["Camera frame"] --> V["On-device object detector"]
  D["ToF distance"] --> P["Distance and threshold check"]
  G["GPS fix"] --> R["Walking route and ETA"]
  M["Microphone and button"] --> A["Local voice command"]
  P --> A["Range alert and optional speech"]
  P --> A
  V --> A
  R --> A
  A --> S["Speaker"]
  V --> T["Device snapshot"]
  P --> T
  R --> T
  T --> B["Vercel API"]
  B --> N["MongoDB"]
  N --> W["Dashboard"]
```

A range above the threshold means the ToF sensor reported a distance above that value within its field of view. An invalid or stale range is displayed as **Range unknown**. A single narrow-beam sensor cannot cover curbs, drop-offs, side obstacles or every surface. Use this prototype for supervised tests alongside the person's usual mobility aid. Local sensing, detection and basic speech can work offline. Online route calculation and dashboard updates require network access. The optional SOS feature is deferred.

## 1. Bring up Raspberry Pi OS and sensors

Use Raspberry Pi Imager to install **Raspberry Pi OS Lite (32-bit)** on the 32 GB microSD card. Connect Ethernet or a supported USB Wi-Fi adapter. Enable I²C and serial hardware in `sudo raspi-config`. Answer **No** to the login shell over serial and **Yes** to serial hardware. Reboot.

| Component | Pi connection |
| --- | --- |
| USB UVC camera | USB-A port. The tested camera is `/dev/video0`; select the matching V4L2 device if numbering changes. |
| VL53L1X breakout | SDA GPIO2, pin 3. SCL GPIO3, pin 5. Verify the breakout supply and use 3.3 V I²C logic. GND to GND. |
| NEO-6M breakout | GPS TX to Pi RX GPIO15, pin 10. Common GND. Follow the breakout supply specification and keep Pi GPIO at 3.3 V logic. GPS RX can stay disconnected for reading. |

| Push-to-talk button | GPIO23, pin 16, to a normally open switch and ground. The software enables a pull-up. |
| USB headset | USB headset to a USB-A port. For a 3.5 mm headset, use a USB audio adapter that supports microphone input and playback. |

Camera, GPS and I²C smoke checks:

```bash
sudo apt update
sudo apt install -y i2c-tools v4l-utils python3-opencv python3-picamera2 \
  python3-venv python3-gpiozero python3-lgpio python3-serial espeak-ng alsa-utils
v4l2-ctl --list-devices
i2cdetect -y 1
ls -l /dev/serial0
```

Expect a response at I²C address `0x29` for one VL53L1X on default wiring. If GPS is attached, check that NMEA sentences are present outdoors before expecting a fix. Tactile output hardware is not part of this build.

The selected headset uses USB audio. Confirm the device is detected with `arecord -l` and `aplay -l`; for a 3.5 mm headset, verify the USB adapter supports both microphone capture and playback. The USB camera and headset are peripherals, so no ADC or I²S amplifier wiring is required.

- Verify headset microphone capture with `arecord -D plughw:<card>,0 -f S16_LE -r 16000 -c 1 -d 3 /tmp/cane-mic.wav`.
- Verify headset playback with `espeak-ng --stdout "Smart cane audio check" | aplay -D plughw:<card>,0`.
- Select the ALSA device names shown by your own Pi with `--capture-device` and `--playback-device`.

## 2. Run the detector and bench telemetry

Run **[the training notebook](../model_training/Smart_Cane_Kaggle.ipynb)** locally or on Kaggle after installing or attaching COCO 2017. Export `cane_pi_bundle.zip` from the notebook and extract it as `model/` at the repository root (or at `/opt/blind-cane/model` on the Pi). Transfer an example JPG to the Pi. Start in the Raspberry Pi scripts folder:

```bash
cd pi_scripts
python3 -m venv --system-site-packages .venv
.venv/bin/pip install adafruit-blinka adafruit-circuitpython-vl53l1x pynmea2
.venv/bin/python -c 'import cv2; print(cv2.__version__)'
.venv/bin/python cane.py --bench --bundle ../model --image /path/to/test.jpg
```

The bench loop cycles example distance values and runs real vision inference if a bundle and image are provided. Logs should include `visionState: ready` with an inference time after a frame is processed. A valid result can contain zero detections. The benchmark test runs the same OpenCV path locally or in Kaggle. Check ONNX loading and inference again on the Pi with the installed OpenCV version. Record inference time and effective update rate over at least 30 frames before adding audio or routing.

To send bench snapshots to the dashboard, read `CANE_DEVICE_KEY` in the Vercel project's production Environment Variables. Enter it at the hidden prompt in the same terminal:

```bash
export CANE_DASHBOARD_URL=https://YOUR-VERCEL-DOMAIN
read -rs -p 'Device key: ' CANE_DEVICE_KEY
printf '\n'
export CANE_DEVICE_KEY
.venv/bin/python cane.py --bench
unset CANE_DEVICE_KEY
```

Open the dashboard, select **Live device**, and use the production `CANE_VIEWER_KEY` from the same Vercel settings. The dashboard should show **Bench device online** and a range reading within one poll. Changing or stopping the Python process lets you test reconnect and stale states. MongoDB retains snapshots for seven days. The dashboard shows the latest six across browser sessions. The dashboard receives fix status and route summaries, with camera frames, microphone audio and raw coordinates kept on the device. The optional walking-route request sends coordinates to the endpoint you configure.

## 3. Run with hardware

Power down before wiring or changing any hardware. Test with the cane fixed in position and known distances measured by a tape. Start with local range reporting, then add the USB camera, GPS and headset audio. Run the telemetry service under the regular device account with permission to access the camera, UART, I²C and audio devices.

```bash
.venv/bin/python cane.py
.venv/bin/python cane.py --bundle ../model --gps /dev/serial0
.venv/bin/python cane.py --bundle ../model --gps /dev/serial0 --speak \
  --playback-device default
```

With `--speak` the button announces navigation status. For push-to-talk, install Vosk in the same venv, download a small compatible English model from [Vosk's model list](https://alphacephei.com/vosk/models), and add the flags below. Confirm that `pip` supplies a compatible ARM wheel and that offline recognition and the camera fit in memory at the same time.

```bash
.venv/bin/pip install vosk
.venv/bin/python cane.py --bundle ../model --gps /dev/serial0 --speak \
  --vosk-model /opt/blind-cane/vosk-en --capture-device default --playback-device default
```

Press the button and say **distance**, **objects** or **navigation**. To enable route estimates add `--route https://YOUR-WALKING-OSRM-HOST --destination LAT LON`, using an OSRM service configured with a foot routing profile. The destination is set when launching the program. Verify the endpoint with a known walk before using its ETA data. A driving-profile endpoint can return plausible but wrong walking estimates.

The default thresholds are for the prototype bench. Measure response and false alerts in shade, sunlight, with angled surfaces, and above/below the sensor beam. Check invalid range, camera unplugged, GPS no-fix and network loss states. With Wi-Fi disconnected the distance sensor and local audio warning path should still respond when audio is enabled. Choose thresholds with `--warn-cm` and `--stop-cm` after supervised testing. In bright light, out-of-range or rejected readings can produce **Range unknown**.

## 4. Start at boot

Copy the project to `/opt/blind-cane`, place the notebook bundle at `/opt/blind-cane/model`, and create the Python venv at its final path. Use a non-root service account with the hardware groups present on your image (typically `gpio`, `i2c`, `video`, `dialout`, `audio`, and sometimes `render`). Update `User=` in `pi_scripts/cane.service` to match that account. Because the checked-in unit uses absolute paths, update its `WorkingDirectory=` and `ExecStart=` paths to the Pi's actual `pi_scripts/` location. Add your tested command flags to `ExecStart=`.

```bash
sudo install -m 600 pi_scripts/smart-cane.env.example /etc/smart-cane.env
sudoedit /etc/smart-cane.env
sudo install -m 644 pi_scripts/cane.service /etc/systemd/system/cane.service
sudo systemctl daemon-reload
sudo systemctl enable --now cane
journalctl -u cane -f
```

Add the device key inside the environment file if cloud telemetry is wanted. For local-only operation leave the environment file absent, or remove both cloud variables. The controller has no systemd network dependency, so local ranging and configured audio feedback can start before a network connection is established.

## Verification record

**Observed Pi 2 camera check (29 November 2026):** `/dev/video0` opened and returned frames. One standalone detector run found `person` at 94.6% confidence and took 30,314.7 ms; two later runs inside the telemetry service took 116,245.0 ms and 116,073.1 ms and each reported one detection. These are functional smoke checks, not accuracy benchmarks. The latest frame is streamed separately from the model's analyzed frame so the displayed bounding box matches the frame used for inference. Service inference is delayed by about 116 seconds and is not real-time obstacle detection. The first service results exceeded the dashboard's former 60-second validation limit; the API now accepts latency measurements up to 300 seconds. Dashboard telemetry and camera uploads reported HTTP 200 before detection completed; post-detection uploads need to be confirmed after this API update deploys.

The Pi runtime pauses 30 seconds after each YOLO pass and gives its inference thread lower CPU scheduling priority on the last available CPU. This leaves other CPUs available to the distance, GPS and audio loops. Since measured inference itself takes about 116 seconds, expect roughly 146 seconds between completed analysis starts; the 30-second value is a cooldown after inference, not the model's execution time.

For a complete hardware validation, also record the Pi board revision, OS build, USB camera and headset models, median/p95 camera processing time over at least 30 frames, range-to-audio latency, false alerts, GPS fix time and runtime on the power bank. Validate on labeled cane-height footage before using any benchmark result as a claims figure. Separate software bench checks from the hardware acceptance results.

References: [Raspberry Pi camera software](https://www.raspberrypi.com/documentation/accessories/camera-software.html), [Debian ARMHF OpenCV](https://packages.debian.org/trixie/armhf/python3-opencv), [VL53L1X datasheet](https://www.st.com/resource/en/datasheet/vl53l1x.pdf), [Adafruit VL53L1X API](https://docs.circuitpython.org/projects/vl53l1x/en/latest/api.html), [Ultralytics ONNX export](https://docs.ultralytics.com/integrations/onnx), [MongoDB Atlas integration with Vercel](https://www.mongodb.com/docs/atlas/reference/partner-integrations/vercel/).
