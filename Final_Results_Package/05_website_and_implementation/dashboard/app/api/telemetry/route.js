/home/alihamdi/.bash_profile: line 13: /home/alihamdi/.cargo/env: No such file or directory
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
      const ageSinceUpload = frame ? Date.now() - frame.receivedAt.getTime() : 0;
      return send(frame && Date.now() - frame.receivedAt.getTime() < 8000
        ? {
          jpeg: frame.jpeg, receivedAt: frame.receivedAt,
          inferenceJpeg: frame.inferenceJpeg ?? null,
          detections: frame.detections ?? [], visionState: frame.visionState ?? 'starting',
          inferenceMs: frame.inferenceMs ?? null,
          inferenceAgeMs: frame.inferenceAgeMs == null ? null : frame.inferenceAgeMs + ageSinceUpload,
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
  const limit = camera ? 256 * 1024 : 8192;
  const reader = request.body?.getReader();
  if (!reader) return send({ error: 'Expected JSON telemetry.' }, 400);
  let body = '';
  let size = 0;
  const decoder = new TextDecoder();
  let snapshot;
  let jpeg;
  let inferenceJpeg;
  let detections;
  let visionState;
  let inferenceMs;
  let inferenceAgeMs;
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
      if (bytes.length > 70000) throw new Error('Camera frame is too large.');
      inferenceJpeg = payload?.inferenceJpeg ?? null;
      if (inferenceJpeg !== null) {
        if (typeof inferenceJpeg !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(inferenceJpeg)) {
          throw new Error('Expected an analyzed JPEG frame.');
        }
        const analyzedBytes = Buffer.from(inferenceJpeg, 'base64');
        if (analyzedBytes.length < 4 || analyzedBytes.length > 70000 ||
            analyzedBytes[0] !== 255 || analyzedBytes[1] !== 216 ||
            analyzedBytes.at(-2) !== 255 || analyzedBytes.at(-1) !== 217) {
          throw new Error('Expected an analyzed JPEG frame.');
        }
      }
      visionState = payload?.visionState ?? 'starting';
      detections = sanitizeDetections(payload?.detections ?? [], visionState);
      inferenceMs = payload?.inferenceMs ?? null;
      if (inferenceMs !== null && (!Number.isFinite(inferenceMs) || inferenceMs < 0 || inferenceMs > 60000)) {
        throw new Error('Invalid inference time.');
      }
      inferenceAgeMs = payload?.inferenceAgeMs ?? null;
      if (inferenceAgeMs !== null && (!Number.isFinite(inferenceAgeMs) || inferenceAgeMs < 0 || inferenceAgeMs > 3600000)) {
        throw new Error('Invalid inference age.');
      }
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
        { $set: { jpeg, inferenceJpeg, detections, visionState, inferenceMs, inferenceAgeMs, receivedAt } }, { upsert: true });
    } else {
      await (await telemetryCollection()).insertOne({ snapshot, receivedAt });
    }
    return send({ ok: true, receivedAt });
  } catch {
    return send({ error: 'Telemetry storage is temporarily unavailable.' }, 502);
  }
}
