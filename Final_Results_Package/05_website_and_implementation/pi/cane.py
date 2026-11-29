"""Run one smart cane. Local ranging and audio feedback run independently of cloud and vision."""
import argparse
import base64
import io
import json
import logging
import math
import os
import queue
import signal
import subprocess
import threading
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

LOG = logging.getLogger("cane")
STOPPING = threading.Event()
SPEECH = queue.Queue(maxsize=2)
ANNOUNCEMENT_LOCK = threading.Lock()
LAST_ANNOUNCEMENT_SIGNATURE = None
LAST_ANNOUNCEMENT_AT = 0.0


class State:
    def __init__(self, config):
        self.lock = threading.Lock()
        self.range_updated = time.monotonic()
        self.vision_updated = time.monotonic()
        self.vision_frame_at = None
        self.inference_jpeg = None
        self.camera_frame = None
        self.fix = None
        self.fix_updated = None
        self.route_updated = None
        self.data = {
            "schema": 1, "source": "bench" if config.bench else "hardware",
            "rangeState": "unavailable", "distanceCm": None, "alert": "unknown",
            "warnCm": config.warn_cm, "stopCm": config.stop_cm,
            "visionState": "starting" if config.bundle else "disabled",
            "inferenceMs": None, "detections": [],
            "gpsState": "searching" if config.gps else "disabled",
            "gpsLatitude": None, "gpsLongitude": None,
            "routeState": "waiting" if config.route else "inactive",
            "remainingM": None, "etaSec": None,
            "audioState": "enabled" if config.speak else "disabled",
            "audioMessage": "",
        }

    def update(self, **values):
        with self.lock:
            self.data.update(values)
            if "rangeState" in values:
                self.range_updated = time.monotonic()
            if "visionState" in values:
                self.vision_updated = time.monotonic()
            if "routeState" in values:
                self.route_updated = time.monotonic()

    def set_fix(self, fix, status, **measurements):
        with self.lock:
            self.data.update(measurements)
            self.fix = fix
            self.fix_updated = time.monotonic()
            self.data["gpsState"] = status
            self.data["gpsLatitude"] = fix[0] if fix else None
            self.data["gpsLongitude"] = fix[1] if fix else None

    def current_fix(self):
        with self.lock:
            return self.fix if self.fix_updated and time.monotonic() - self.fix_updated < 6 else None

    def snapshot(self, include_inference_jpeg=False):
        with self.lock:
            values = self.data.copy()
            now = time.monotonic()
            if values["source"] == "hardware" and now - self.range_updated > 0.45:
                values.update(rangeState="unavailable", distanceCm=None, alert="unknown", rangeIntervalMs=None)
            latency_seconds = (values["inferenceMs"] or 0) / 1000
            vision_timeout = max(45.0, latency_seconds * 1.75 + 5)
            if values["visionState"] in ("starting", "ready") and now - self.vision_updated > vision_timeout:
                values.update(visionState="unavailable", inferenceMs=None, detections=[])
            values["inferenceAgeMs"] = (
                milliseconds(now - self.vision_frame_at)
                if self.vision_frame_at is not None and values["visionState"] == "ready" else None
            )
            if self.fix_updated is not None and now - self.fix_updated >= 6:
                values.update(gpsState="unavailable", gpsLatitude=None, gpsLongitude=None, gpsIntervalMs=None)
            if not self.camera_frame or now - self.camera_frame[0] >= 5:
                values["cameraCaptureMs"] = None
            if include_inference_jpeg:
                values["inferenceJpeg"] = self.inference_jpeg if values["visionState"] == "ready" else None
            if values["routeState"] == "ready" and (
                values["gpsState"] != "fixed" or now - self.route_updated > 60
            ):
                values.update(routeState="waiting", remainingM=None, etaSec=None)
            return values

    def update_vision(self, detections, latency_ms, frame_captured_at, inference_jpeg):
        with self.lock:
            self.data.update(visionState="ready", detections=detections, inferenceMs=latency_ms)
            self.vision_updated = time.monotonic()
            self.vision_frame_at = frame_captured_at
            self.inference_jpeg = inference_jpeg


def milliseconds(seconds):
    return round(seconds * 1000, 1)


def announce(text, config):
    if config.speak:
        try:
            SPEECH.put_nowait(text)
        except queue.Full:
            try:
                SPEECH.get_nowait()
            except queue.Empty:
                pass
            SPEECH.put_nowait(text)


def audio_loop(state, config):
    while not STOPPING.is_set():
        try:
            text = SPEECH.get(timeout=0.5)
        except queue.Empty:
            continue
        try:
            pcm = subprocess.run(["espeak-ng", "--stdout", "-s", "145", text],
                                 capture_output=True, timeout=7, check=True).stdout
            subprocess.run(["aplay", "-q", "-D", config.playback_device], input=pcm,
                           timeout=10, check=True)
            state.update(audioState="enabled", audioMessage=text)
        except (OSError, subprocess.SubprocessError):
            state.update(audioState="error")
            LOG.warning("Audio playback failed")


def answer(state, config, intent):
    current = state.snapshot()
    if intent in ("distance", "status"):
        distance = current["distanceCm"]
        announce("Range sensor unavailable." if distance is None else
                 f"Obstacle sensor reads {round(distance)} centimeters.", config)
    elif intent == "objects":
        objects = list(dict.fromkeys(item["label"] for item in current["detections"]))[:3]
        if current["visionState"] != "ready":
            announce("Camera detections are unavailable.", config)
        else:
            announce("I see " + ", ".join(objects) if objects else "No objects recognized.", config)
    else:
        meters, seconds = current["remainingM"], current["etaSec"]
        if meters is None:
            announce("Route unavailable. GPS is " + current["gpsState"] + ".", config)
        else:
            announce(f"About {round(meters)} meters remaining and {math.ceil(seconds / 60)} minutes to arrival.", config)


def voice_loop(state, config, button):
    try:
        from vosk import KaldiRecognizer, Model
        model = Model(str(config.vosk_model))
    except (OSError, RuntimeError, ImportError) as exc:
        LOG.error("Voice recognition disabled: %s", exc)
        if button:
            button.when_pressed = lambda: answer(state, config, "navigation")
        return
    while not STOPPING.wait(0.1):
        if not button.is_pressed:
            continue
        try:
            recording = subprocess.run(
                ["arecord", "-q", "-D", config.capture_device, "-f", "S16_LE",
                 "-r", "16000", "-c", "1", "-d", "3", "-t", "wav", "-"],
                capture_output=True, timeout=6, check=True).stdout
            with wave.open(io.BytesIO(recording), "rb") as audio:
                recognizer = KaldiRecognizer(model, 16000,
                                             '["distance", "objects", "navigation", "status", "[unk]"]')
                complete = recognizer.AcceptWaveform(audio.readframes(audio.getnframes()))
                result = recognizer.Result() if complete else recognizer.FinalResult()
            words = json.loads(result).get("text", "").split()
            intent = next((word for word in words if word in {"distance", "objects", "navigation", "status"}), None)
            if intent:
                answer(state, config, intent)
            else:
                announce("Try distance, objects, or navigation.", config)
        except (OSError, subprocess.SubprocessError, wave.Error, EOFError, ValueError):
            LOG.warning("Microphone capture failed")
            announce("Microphone unavailable.", config)
        while button.is_pressed and not STOPPING.wait(0.1):
            pass


def vision_loop(state, config):
    try:
        try:
            available_cpus = sorted(os.sched_getaffinity(0))
            if len(available_cpus) > 1:
                vision_cpu = available_cpus[-1]
                os.sched_setaffinity(0, {vision_cpu})
                LOG.info("YOLO inference limited to CPU %d", vision_cpu)
            os.setpriority(os.PRIO_PROCESS, threading.get_native_id(), 10)
            LOG.info("YOLO inference thread lowered to nice 10 to favor sensor/audio threads")
        except (AttributeError, OSError) as exc:
            LOG.warning("Could not lower YOLO CPU scheduling priority: %s", exc)

        import cv2
        from detector import Detector

        cv2.setNumThreads(1)
        detector = Detector(config.bundle)
        camera = None
        if config.image:
            frame = cv2.imread(str(config.image))
            if frame is None:
                raise ValueError("Cannot open the selected test image")
        elif not config.camera_device:
            from picamera2 import Picamera2
            camera = Picamera2()
            camera.configure(camera.create_video_configuration(
                main={"size": (640, 480), "format": "RGB888"}, buffer_count=2))
            camera.start()
        last_frame = None
        try:
            while not STOPPING.is_set():
                if config.camera_device:
                    with state.lock:
                        sample = state.camera_frame
                    if not sample or sample[0] == last_frame or time.monotonic() - sample[0] >= 5:
                        STOPPING.wait(0.2)
                        continue
                    frame_captured_at, frame = sample
                    last_frame = frame_captured_at
                elif camera:
                    frame = camera.capture_array("main")
                    frame_captured_at = time.monotonic()
                else:
                    frame_captured_at = time.monotonic()
                detections, latency = detector.predict(frame)
                height, width = frame.shape[:2]
                analyzed_frame = cv2.resize(frame, (320, max(1, round(height * 320 / width))))
                encoded_ok, encoded_frame = cv2.imencode(
                    ".jpg", analyzed_frame, [cv2.IMWRITE_JPEG_QUALITY, 55])
                inference_jpeg = (
                    base64.b64encode(encoded_frame).decode("ascii")
                    if encoded_ok and encoded_frame.nbytes < 70000 else None
                )
                state.update_vision(detections, latency, frame_captured_at, inference_jpeg)
                LOG.info("Vision inference complete: %.1f ms, %d detections", latency, len(detections))
                announce_live_status(state, config)
                if STOPPING.wait(config.vision_interval):
                    break
        finally:
            if camera is not None:
                camera.close()
    except Exception:
        state.update(visionState="unavailable", detections=[], inferenceMs=None)
        announce_live_status(state, config)
        LOG.exception("Vision unavailable")


def usb_camera_loop(state, device):
    import cv2

    while not STOPPING.is_set():
        camera = cv2.VideoCapture(device, cv2.CAP_V4L2)
        try:
            camera.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            if camera.isOpened() and not camera.set(
                cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"YUYV")
            ):
                LOG.warning("USB camera rejected YUYV; requesting MJPEG")
                camera.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
            if camera.isOpened():
                fourcc = int(camera.get(cv2.CAP_PROP_FOURCC))
                pixel_format = bytes((fourcc >> shift) & 255 for shift in (0, 8, 16, 24))
                LOG.info("USB camera %s opened: %dx%d %s", device,
                         camera.get(cv2.CAP_PROP_FRAME_WIDTH),
                         camera.get(cv2.CAP_PROP_FRAME_HEIGHT),
                         pixel_format.decode("ascii", errors="replace"))
            camera.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            while camera.isOpened() and not STOPPING.is_set():
                started = time.monotonic()
                ok, frame = camera.read()
                if not ok:
                    break
                captured = time.monotonic()
                with state.lock:
                    state.camera_frame = (captured, frame)
                    state.data["cameraCaptureMs"] = milliseconds(captured - started)
                STOPPING.wait(0.15)
        except cv2.error:
            LOG.exception("USB camera capture failed")
        finally:
            camera.release()
            with state.lock:
                state.camera_frame = None
        if not STOPPING.wait(3):
            LOG.warning("Reopening USB camera %s", device)


def camera_upload_loop(state, config):
    import cv2

    last_frame = None
    last_logged = None
    while not STOPPING.is_set():
        with state.lock:
            sample = state.camera_frame
        if sample and sample[0] != last_frame and time.monotonic() - sample[0] < 5:
            last_frame, frame = sample
            height, width = frame.shape[:2]
            preview = cv2.resize(frame, (320, max(1, round(height * 320 / width))))
            current = state.snapshot(include_inference_jpeg=True)
            detections = current["detections"] if current["visionState"] == "ready" else []
            inference_jpeg = current.pop("inferenceJpeg")
            ok, jpeg = cv2.imencode(".jpg", preview, [cv2.IMWRITE_JPEG_QUALITY, 55])
            if ok and jpeg.nbytes < 70000:
                try:
                    status = upload(config, {
                        "jpeg": base64.b64encode(jpeg).decode("ascii"),
                        "inferenceJpeg": inference_jpeg,
                        "visionState": current["visionState"],
                        "detections": detections,
                        "inferenceMs": current["inferenceMs"],
                        "inferenceAgeMs": current["inferenceAgeMs"],
                    }, "?view=camera")
                    now = time.monotonic()
                    if last_logged is None or now - last_logged >= 60:
                        LOG.info("Camera upload HTTP %s", status)
                        last_logged = now
                except OSError as exc:
                    last_logged = None
                    LOG.warning("Camera upload unavailable (%s)", exc)
        STOPPING.wait(1)


def gps_loop(state, device):
    import pynmea2
    import serial

    started = time.monotonic()
    first_fix = None
    while not STOPPING.is_set():
        previous = None
        try:
            with serial.Serial(device, 9600, timeout=1, exclusive=True) as port:
                while not STOPPING.is_set():
                    line = port.readline().decode("ascii", errors="ignore").strip()
                    if line[3:6] != "RMC":
                        continue
                    try:
                        message = pynmea2.parse(line, check=True)
                    except pynmea2.ParseError:
                        continue
                    now = time.monotonic()
                    interval = milliseconds(now - previous) if previous is not None and now - previous < 60 else None
                    previous = now
                    fix = None
                    if message.status == "A" and message.lat and message.lon:
                        fix = (message.latitude, message.longitude)
                        if first_fix is None:
                            first_fix = milliseconds(now - started)
                    state.set_fix(fix, "fixed" if fix else "searching",
                                  gpsIntervalMs=interval, gpsFirstFixMs=first_fix)
        except OSError:
            state.set_fix(None, "unavailable", gpsIntervalMs=None)
            LOG.exception("GPS unavailable")
            STOPPING.wait(3)


def route_loop(state, base_url, destination):
    dest_lat, dest_lon = destination
    while not STOPPING.is_set():
        fix = state.current_fix()
        if fix is None:
            state.update(routeState="waiting", remainingM=None, etaSec=None)
            STOPPING.wait(3)
            continue
        latitude, longitude = fix
        url = (f"{base_url.rstrip('/')}/route/v1/foot/"
               f"{longitude:.6f},{latitude:.6f};{dest_lon:.6f},{dest_lat:.6f}?overview=false")
        try:
            with urllib.request.urlopen(url, timeout=5) as response:
                routes = json.load(response)["routes"]
            meters = float(routes[0]["distance"])
            seconds = float(routes[0]["duration"])
            if not 0 <= meters <= 10000000 or not 0 <= seconds <= 604800:
                raise ValueError("Route metrics out of bounds")
            state.update(routeState="ready", remainingM=meters, etaSec=seconds)
        except (OSError, KeyError, ValueError, IndexError, TypeError):
            state.update(routeState="unavailable", remainingM=None, etaSec=None)
            LOG.warning("Routing endpoint unavailable or destination unreachable")
        STOPPING.wait(25)


def upload(config, data, suffix=""):
    headers = {"Content-Type": "application/json", "Authorization": "Bearer " + config.key}
    protection_bypass = os.environ.get("CANE_VERCEL_BYPASS")
    if protection_bypass:
        headers["x-vercel-protection-bypass"] = protection_bypass
    request = urllib.request.Request(
        config.url.rstrip("/") + "/api/telemetry" + suffix,
        data=json.dumps(data, allow_nan=False).encode(), headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=6) as response:
            return response.status
    except urllib.error.HTTPError as error:
        with error:
            response_type = error.headers.get_content_type()
            raise OSError(f"HTTP {error.code} ({response_type})") from None


def telemetry_loop(state, config):
    while not STOPPING.is_set():
        try:
            LOG.info("Dashboard upload HTTP %s", upload(config, state.snapshot()))
        except OSError as exc:
            LOG.warning("Dashboard upload unavailable (%s)", exc)
        STOPPING.wait(config.telemetry_interval)


def announce_live_status(state, config):
    global LAST_ANNOUNCEMENT_SIGNATURE, LAST_ANNOUNCEMENT_AT

    current = state.snapshot()
    detections = current["detections"] if current["visionState"] == "ready" else []
    objects = tuple(dict.fromkeys(item["label"] for item in detections))[:3]
    signature = (current["alert"], current["visionState"], objects)
    now = time.monotonic()
    if current["alert"] == "unknown" and current["visionState"] == "starting":
        return
    with ANNOUNCEMENT_LOCK:
        if signature == LAST_ANNOUNCEMENT_SIGNATURE:
            return
        if signature != getattr(announce_live_status, "pending", None):
            announce_live_status.pending = signature
            announce_live_status.pending_since = now
        urgent = current["alert"] == "stop"
        if not urgent and now - announce_live_status.pending_since < 0.75:
            return
        if not urgent and LAST_ANNOUNCEMENT_AT and now - LAST_ANNOUNCEMENT_AT < 2.5:
            return

        parts = []
        distance = current["distanceCm"]
        if current["alert"] == "stop":
            parts.append(f"Stop. Close obstacle, {round(distance)} centimeters." if distance is not None
                         else "Stop. Close obstacle.")
        elif current["alert"] == "caution":
            parts.append(f"Caution. Obstacle {round(distance)} centimeters away." if distance is not None
                         else "Caution. Obstacle ahead.")
        elif current["alert"] == "clear":
            parts.append(f"Obstacle range clear at {round(distance)} centimeters." if distance is not None
                         else "Obstacle range clear.")
        else:
            parts.append("Obstacle distance sensor unavailable.")

        vision = current["visionState"]
        if vision == "ready":
            frame_age = current["inferenceAgeMs"]
            verb = "Camera detected " if frame_age is not None and frame_age > 5000 else "Camera detects "
            parts.append(verb + ", ".join(objects) + "." if objects
                         else "Camera detects no recognized objects.")
            if frame_age is not None and frame_age > 5000:
                parts.append(f"That camera frame is about {round(frame_age / 1000)} seconds old.")
        elif vision == "unavailable":
            parts.append("Camera detection unavailable.")
        elif vision == "disabled":
            parts.append("Camera object detection is disabled.")
        else:
            parts.append("Camera detection is starting.")

        LAST_ANNOUNCEMENT_SIGNATURE = signature
        LAST_ANNOUNCEMENT_AT = now
    announce(" ".join(parts), config)


def ranges(config, state):
    import board
    import adafruit_vl53l1x

    sensor = adafruit_vl53l1x.VL53L1X(board.I2C())
    sensor.distance_mode = 2
    sensor.timing_budget = 50
    sensor.start_ranging()
    last_valid = 0
    distance = None
    interval = None
    try:
        while not STOPPING.wait(0.025):
            now = time.monotonic()
            try:
                if sensor.data_ready:
                    try:
                        reading = sensor.distance
                    finally:
                        sensor.clear_interrupt()
                    distance = float(reading) if reading is not None and 0 <= reading <= 400 else None
                    if distance is not None:
                        interval = milliseconds(now - last_valid) if last_valid and now - last_valid <= 0.30 else None
                        last_valid = now
                if now - last_valid > 0.30:
                    distance = None
            except (OSError, RuntimeError):
                distance = None
                last_valid = 0
            alert = range_alert(distance, config)
            state.update(rangeState="ready" if distance is not None else "unavailable",
                         distanceCm=distance, alert=alert,
                         rangeIntervalMs=interval if distance is not None else None)
            announce_live_status(state, config)
    finally:
        sensor.stop_ranging()


def range_alert(distance, config):
    if distance is None:
        return "unknown"
    if distance <= config.stop_cm:
        return "stop"
    if distance <= config.warn_cm:
        return "caution"
    return "clear"


def bench_loop(state, config):
    distances = (230, 130, 62, None, 185)
    index = 0
    while not STOPPING.is_set():
        distance = distances[index % len(distances)]
        alert = range_alert(distance, config)
        state.update(rangeState="ready" if distance is not None else "unavailable",
                     distanceCm=distance, alert=alert)
        LOG.info("Bench snapshot: %s", json.dumps(state.snapshot()))
        index += 1
        if STOPPING.wait(12):
            return


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bench", action="store_true", help="Exercise telemetry without touching hardware")
    parser.add_argument("--bundle", type=Path, help="Directory containing model.json and cane.onnx")
    parser.add_argument("--image", type=Path, help="Optional bench test image")
    parser.add_argument("--camera-device", help="USB camera path, for example /dev/video0")
    parser.add_argument("--gps", help="GPS serial device, for example /dev/serial0")
    parser.add_argument("--warn-cm", type=int, default=150)
    parser.add_argument("--stop-cm", type=int, default=80)
    button = parser.add_mutually_exclusive_group()
    button.add_argument("--button-gpio", type=int, default=23)
    button.add_argument("--no-button", dest="button_gpio", action="store_const", const=None)
    parser.add_argument("--speak", action="store_true", help="Enable offline text-to-speech")
    parser.add_argument("--playback-device", default="default")
    parser.add_argument("--capture-device", default="default")
    parser.add_argument("--vosk-model", type=Path)
    parser.add_argument("--route", help="HTTPS endpoint backed by a walking/foot OSRM profile")
    parser.add_argument("--destination", type=float, nargs=2, metavar=("LAT", "LON"))
    parser.add_argument("--vision-interval", type=float, default=30.0,
                        help="Seconds to pause after each YOLO inference (default: 30)")
    parser.add_argument("--telemetry-interval", type=int, default=25)
    config = parser.parse_args()
    config.url = os.environ.get("CANE_DASHBOARD_URL")
    config.key = os.environ.get("CANE_DEVICE_KEY")
    if not 1 <= config.stop_cm < config.warn_cm <= 400:
        parser.error("Expected 1 <= stop cm < warn cm <= 400")
    if config.image and not (config.bench and config.bundle):
        parser.error("--image requires --bench and --bundle")
    if config.bench and (config.camera_device or config.gps or config.route or config.speak or (config.bundle and not config.image)):
        parser.error("--bench does not open the camera, microphone, GPS or other hardware")
    if config.vosk_model and (not config.speak or config.button_gpio is None):
        parser.error("--vosk-model requires --speak and a button")
    if config.route and (not config.route.startswith("https://") or not config.gps or not config.destination):
        parser.error("Routing requires an HTTPS URL, --gps and --destination LAT LON")
    if config.destination and (not config.route or not (
        -90 <= config.destination[0] <= 90 and -180 <= config.destination[1] <= 180
    )):
        parser.error("Destination requires a route endpoint and valid latitude/longitude")
    if bool(config.url) != bool(config.key):
        parser.error("Set both CANE_DASHBOARD_URL and CANE_DEVICE_KEY for live telemetry")
    if config.url and not config.url.startswith("https://"):
        parser.error("CANE_DASHBOARD_URL must start with https://")
    if not 0.1 <= config.vision_interval <= 300 or not 5 <= config.telemetry_interval <= 40:
        parser.error("Vision interval must be 0.1–300 seconds and telemetry interval 5–40 seconds")
    return config


def start(target, *args):
    thread = threading.Thread(target=target, args=args, daemon=True)
    thread.start()
    return thread


def main():
    config = parse_args()
    signal.signal(signal.SIGTERM, lambda *_: STOPPING.set())
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    state = State(config)
    button = None
    if config.camera_device:
        start(usb_camera_loop, state, config.camera_device)
        if config.url:
            start(camera_upload_loop, state, config)
    if config.bundle:
        start(vision_loop, state, config)
    if config.gps:
        start(gps_loop, state, config.gps)
    if config.route:
        start(route_loop, state, config.route, config.destination)
    if config.speak:
        start(audio_loop, state, config)
    if config.speak and config.button_gpio is not None:
        from gpiozero import Button
        button = Button(config.button_gpio, pull_up=True, bounce_time=0.1)
        if config.vosk_model:
            start(voice_loop, state, config, button)
        else:
            button.when_pressed = lambda: answer(state, config, "navigation")
    try:
        # Initialize the bench feed before publishing so its first snapshot has a reading.
        if config.bench:
            state.update(rangeState="ready", distanceCm=230, alert=range_alert(230, config))
            worker = start(bench_loop, state, config)
            if config.url:
                start(telemetry_loop, state, config)
            while worker.is_alive():
                worker.join(timeout=0.5)
        else:
            if config.url:
                start(telemetry_loop, state, config)
            ranges(config, state)
    except KeyboardInterrupt:
        pass
    finally:
        STOPPING.set()
        if button is not None:
            button.close()


if __name__ == "__main__":
    main()
