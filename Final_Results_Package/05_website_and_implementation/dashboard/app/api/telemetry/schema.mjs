/home/alihamdi/.bash_profile: line 13: /home/alihamdi/.cargo/env: No such file or directory
function must(condition) {
  if (!condition) throw new Error('invalid snapshot');
}
function choice(value, values) {
  must(values.includes(value));
  return value;
}
function number(value, min, max) {
  must(Number.isFinite(value) && value >= min && value <= max);
  return value;
}
function optional(value, min, max) {
  return value == null ? null : number(value, min, max);
}
function label(value) {
  must(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,39}$/.test(value));
  return value;
}

function spokenMessage(value) {
  must(typeof value === 'string' && value.length <= 240);
  return value;
}

export function sanitizeDetections(value, visionState) {
  must(Array.isArray(value) && value.length <= 8);
  choice(visionState, ['starting', 'ready', 'unavailable', 'disabled']);
  must(visionState === 'ready' || value.length === 0);
  return value.map((item) => {
    must(Array.isArray(item.box) && item.box.length === 4);
    const [x1, y1, x2, y2] = item.box.map((part) => number(part, 0, 1));
    must(x1 < x2 && y1 < y2);
    return { label: label(item.label), confidence: number(item.confidence, 0, 1), box: [x1, y1, x2, y2] };
  });
}

export function sanitize(value) {
  must(value && value.schema === 1 && Array.isArray(value.detections) && value.detections.length <= 8);
  const rangeState = choice(value.rangeState, ['ready', 'unavailable']);
  const visionState = choice(value.visionState, ['starting', 'ready', 'unavailable', 'disabled']);
  const distanceCm = optional(value.distanceCm, 0, 400);
  const alert = choice(value.alert, ['clear', 'caution', 'stop', 'unknown']);
  const warnCm = number(value.warnCm, 1, 400);
  const stopCm = number(value.stopCm, 1, warnCm - 1);
  const healthyRange = rangeState === 'ready' && distanceCm !== null;
  must(healthyRange || (rangeState === 'unavailable' && distanceCm === null));
  must(alert === (healthyRange ? distanceCm <= stopCm ? 'stop' : distanceCm <= warnCm ? 'caution' : 'clear' : 'unknown'));
  must(visionState === 'ready' || value.detections.length === 0);
  must(visionState === 'ready' || value.inferenceMs == null);
  const routeState = choice(value.routeState, ['inactive', 'waiting', 'ready', 'unavailable']);
  const gpsState = choice(value.gpsState, ['fixed', 'searching', 'unavailable', 'disabled']);
  const gpsLatitude = optional(value.gpsLatitude, -90, 90);
  const gpsLongitude = optional(value.gpsLongitude, -180, 180);
  must((gpsLatitude === null) === (gpsLongitude === null));
  must(gpsState === 'fixed' || gpsLatitude === null);
  const remainingM = optional(value.remainingM, 0, 10000000);
  const etaSec = optional(value.etaSec, 0, 604800);
  must(routeState === 'ready' ? gpsState === 'fixed' && remainingM !== null && etaSec !== null :
    remainingM === null && etaSec === null);
  return {
    schema: 1,
    source: choice(value.source, ['bench', 'hardware']),
    rangeState, visionState, distanceCm, alert, warnCm, stopCm, routeState, gpsState,
    gpsLatitude, gpsLongitude,
    rangeIntervalMs: optional(value.rangeIntervalMs, 0, 10000),
    gpsIntervalMs: optional(value.gpsIntervalMs, 0, 60000),
    gpsFirstFixMs: optional(value.gpsFirstFixMs, 0, 1e12),
    cameraCaptureMs: optional(value.cameraCaptureMs, 0, 60000),
    remainingM, etaSec,
    audioState: choice(value.audioState, ['enabled', 'disabled', 'error']),
    audioMessage: spokenMessage(value.audioMessage ?? ''),
    inferenceMs: optional(value.inferenceMs, 0, 60000),
    inferenceAgeMs: optional(value.inferenceAgeMs, 0, 3600000),
    detections: sanitizeDetections(value.detections, visionState),
  };
}
