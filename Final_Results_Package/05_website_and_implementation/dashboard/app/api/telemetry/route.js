import { createHash, timingSafeEqual } from 'node:crypto';
import { cameraCollection, telemetryCollection } from '../../../lib/mongodb.mjs';
import { sanitize, sanitizeDetections } from './schema.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const hash = (value) => createHash('sha256').update(value).digest();
const send = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
});
const ready = () => process.env.MONGODB_URI &&
  process.env.CANE_DEVICE_KEY && process.env.CANE_VIEWER_KEY;

const cameraRequest = (request) => new URL(request.url).searchParams.get('view') === 'camera';

function authorized(request, key) {
  const header = request.headers.get('authorization') || '';
  return header.startsWith('Bearer ') && timingSafeEqual(hash(header.slice(7)), hash(key));
}

export async function GET(request) {
  if (!ready()) return send({ error: 'Live telemetry is awaiting setup.' }, 503);
  if (!authorized(request, process.env.CANE_VIEWER_KEY)) return send({ error: 'Check the dashboard key.' }, 401);
  try {
    if (cameraRequest(request)) {
      const frame = await (await cameraCollection()).findOne({ _id: 'latest' });
      return send(frame && Date.now() - frame.receivedAt.getTime() < 8000
        ? {
          jpeg: frame.jpeg, receivedAt: frame.receivedAt,
          detections: frame.detections ?? [], visionState: frame.visionState ?? 'starting',
          inferenceMs: frame.inferenceMs ?? null,
        } : { jpeg: null, detections: [], visionState: 'unavailable', inferenceMs: null });
    }
    const collection = await telemetryCollection();
    const history = await collection.find({}, { projection: { _id: 0 } })
      .sort({ receivedAt: -1, _id: -1 }).limit(60).toArray();
    const latest = history[0];
    return send({ snapshot: latest?.snapshot ?? null, receivedAt: latest?.receivedAt ?? null, history });
  } catch {
    return send({ error: 'Telemetry storage is temporarily unavailable.' }, 502);
  }
}

export async function POST(request) {
  if (!ready()) return send({ error: 'Live telemetry is awaiting setup.' }, 503);
  if (!authorized(request, process.env.CANE_DEVICE_KEY)) return send({ error: 'Unauthorized device.' }, 401);
  const camera = cameraRequest(request);
  const limit = camera ? 96 * 1024 : 8192;
  const reader = request.body?.getReader();
  if (!reader) return send({ error: 'Expected JSON telemetry.' }, 400);
  let body = '';
  let size = 0;
  const decoder = new TextDecoder();
  let snapshot;
  let jpeg;
  let detections;
  let visionState;
  let inferenceMs;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return send({ error: 'Payload exceeds the allowed size.' }, 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    const payload = JSON.parse(body + decoder.decode());
    if (camera) {
      jpeg = payload?.jpeg;
      if (typeof jpeg !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(jpeg)) {
        return send({ error: 'Expected a JPEG frame.' }, 400);
      }
      const bytes = Buffer.from(jpeg, 'base64');
      if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 ||
          bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
        return send({ error: 'Expected a JPEG frame.' }, 400);
      }
      visionState = payload?.visionState ?? 'starting';
      detections = sanitizeDetections(payload?.detections ?? [], visionState);
      inferenceMs = payload?.inferenceMs == null ? null :
        Number.isFinite(payload.inferenceMs) && payload.inferenceMs >= 0 && payload.inferenceMs <= 60000
          ? payload.inferenceMs : (() => { throw new Error('invalid inference time'); })();
    } else {
      snapshot = sanitize(payload);
    }
  } catch {
    return send({ error: 'Invalid telemetry snapshot.' }, 400);
  }
  try {
    const receivedAt = new Date();
    if (camera) {
      await (await cameraCollection()).updateOne({ _id: 'latest' },
        { $set: { jpeg, detections, visionState, inferenceMs, receivedAt } }, { upsert: true });
    } else {
      await (await telemetryCollection()).insertOne({ snapshot, receivedAt });
    }
    return send({ ok: true, receivedAt });
  } catch {
    return send({ error: 'Telemetry storage is temporarily unavailable.' }, 502);
  }
}
