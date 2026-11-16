# Smart Cane | Raspberry Pi 2 Model B deployment

Project source is `Cap.pdf`. Configure the dashboard using [the Next.js and MongoDB setup](dashboard/README.md).

## Inputs and outputs

| Input | Processing | Output |
| --- | --- | --- |
| CSI camera, 640 × 480 frame | Letterbox to the size declared in the exported bundle, run YOLOv8n ONNX with OpenCV CPU, filter by confidence and apply class-aware NMS | Up to eight object labels, scores, normalized boxes and inference time |
| VL53L1X ToF over I²C | Read valid centimeters and compare with configurable demo thresholds | Pulsed vibration at or below 150 cm, steady vibration at or below 80 cm, optional voice alert |
| NEO-6M over UART | Validate NMEA RMC checksum and fix. Optionally query a walking-route endpoint for a configured destination | GPS fix state, distance remaining and estimated time to arrival |
| INMP441 and push-to-talk button | Capture three seconds of microphone audio and recognize a small English command vocabulary with Vosk | Speaker reads distance, recognized objects or navigation status |
| Device snapshot | Send JSON over outbound HTTPS to a Vercel API that stores authorized snapshots in MongoDB | Dashboard refreshes every six seconds and flags device updates older than 55 seconds |

```mermaid
flowchart TD
  C["Camera frame"] --> V["On-device object detector"]
  D["ToF distance"] --> P["Distance and threshold check"]
  G["GPS fix"] --> R["Walking route and ETA"]
  M["Microphone and button"] --> A["Local voice command"]
  P --> F["Vibration motor"]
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
| Camera | CSI socket and matching ribbon cable. Power down before reseating. |
| VL53L1X breakout | SDA GPIO2, pin 3. SCL GPIO3, pin 5. Verify the breakout supply and use 3.3 V I²C logic. GND to GND. |
| NEO-6M breakout | GPS TX to Pi RX GPIO15, pin 10. Common GND. Follow the breakout supply specification and keep Pi GPIO at 3.3 V logic. GPS RX can stay disconnected for reading. |
| Vibration motor | GPIO17, pin 11, controls a transistor or logic-level MOSFET with a pull-down. Power the motor from a supply suited to the motor, share ground, and fit a flyback diode with its cathode toward motor supply positive. |
| Push-to-talk button | GPIO23, pin 16, to a normally open switch and ground. The software enables a pull-up. |
| INMP441 and MAX98357A | Shared BCLK GPIO18, pin 12, and word select GPIO19, pin 35. Mic data to GPIO20, pin 38. Amplifier data from GPIO21, pin 40. The microphone uses 3.3 V, and the amplifier uses the supply specified for its breakout. Wire the speaker across the amplifier's two speaker output terminals. |

Camera, GPS and I²C smoke checks:

```bash
sudo apt update
sudo apt install -y rpicam-apps-lite i2c-tools python3-opencv python3-picamera2 \
  python3-venv python3-gpiozero python3-lgpio python3-serial espeak-ng alsa-utils
rpicam-hello --list-cameras
rpicam-still -n -t 1500 -o /tmp/cane-camera.jpg
i2cdetect -y 1
ls -l /dev/serial0
```

Expect a response at I²C address `0x29` for one VL53L1X on default wiring. If GPS is attached, check that NMEA sentences are present outdoors before expecting a fix. Keep the motor disconnected during first sensor bring-up.

Microphone and amplifier on the same I²S bus require an ALSA configuration that exposes both capture and playback with compatible formats and clocks. Verify that configuration for your board image with `arecord -l` and `aplay -l`. Recheck the INMP441 left/right-select strap and try a known good capture before configuring Vosk. The GPIO wiring alone does not configure the audio devices.

- Verify the chosen capture device with `arecord -D plughw:<card>,0 -f S16_LE -r 16000 -c 1 -d 3 /tmp/cane-mic.wav`.
- Verify playback with `espeak-ng --stdout "Smart cane audio check" | aplay -D plughw:<card>,0`.
- Use ALSA device names reported by your own board. A USB audio device can exercise the software path while verifying the I²S configuration.

## 2. Run the detector and bench telemetry

Run **Smart_Cane_Kaggle.ipynb** locally or on Kaggle after installing or attaching COCO 2017. Extract `cane_pi_bundle.zip` into a folder called `model/` beside `pi/`. Transfer the package and an example JPG to the Pi. Start from the extracted project folder:

```bash
cd pi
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

Power down before connecting the motor driver. Test with the cane fixed in position and known distances measured by a tape. Start with local range output, add the camera, and then add GPS and audio.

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

The default thresholds are for the prototype bench. Measure response and false alerts in shade, sunlight, with angled surfaces, and above/below the sensor beam. Check invalid range, camera unplugged, GPS no-fix and network loss states. With Wi-Fi disconnected the distance sensor and motor should still respond. Choose thresholds with `--warn-cm` and `--stop-cm` after supervised testing. In bright light, out-of-range or rejected readings can produce **Range unknown**.

## 4. Start at boot

Copy the project to `/opt/blind-cane`, place the notebook bundle at `/opt/blind-cane/model`, and create the Python venv at its final path. Use a non-root service account with the hardware groups present on your image (typically `gpio`, `i2c`, `video`, `dialout`, `audio`, and sometimes `render`). Update `User=` in `pi/cane.service` to match that account. Add your tested command flags to `ExecStart=`.

```bash
sudo install -m 600 pi/smart-cane.env.example /etc/smart-cane.env
sudoedit /etc/smart-cane.env
sudo install -m 644 pi/cane.service /etc/systemd/system/cane.service
sudo systemctl daemon-reload
sudo systemctl enable --now cane
journalctl -u cane -f
```

Add the device key inside the environment file if cloud telemetry is wanted. For local-only operation leave the environment file absent, or remove both cloud variables. The controller has no systemd network dependency, so local feedback can start before a network connection is established.

## Verification record

Record Pi board revision, OS build, camera module, actual I²S setup, median/p95 camera processing time, sensor-to-motor latency, false alerts, GPS fix time and runtime on the power bank. Validate on labeled cane-height footage before using any benchmark result as a claims figure. Separate software bench checks from the hardware acceptance results.

References: [Raspberry Pi camera software](https://www.raspberrypi.com/documentation/accessories/camera-software.html), [Debian ARMHF OpenCV](https://packages.debian.org/trixie/armhf/python3-opencv), [VL53L1X datasheet](https://www.st.com/resource/en/datasheet/vl53l1x.pdf), [Adafruit VL53L1X API](https://docs.circuitpython.org/projects/vl53l1x/en/latest/api.html), [Ultralytics ONNX export](https://docs.ultralytics.com/integrations/onnx), [MongoDB Atlas integration with Vercel](https://www.mongodb.com/docs/atlas/reference/partner-integrations/vercel/).
