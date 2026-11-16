import { createHash, timingSafeEqual } from 'node:crypto';
import { telemetryCollection } from '../../../lib/mongodb.mjs';
import { sanitize } from './schema.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const hash = (value) => createHash('sha256').update(value).digest();
const send = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
});
const ready = () => process.env.MONGODB_URI &&
  process.env.CANE_DEVICE_KEY && process.env.CANE_VIEWER_KEY;

function authorized(request, key) {
  const header = request.headers.get('authorization') || '';
  return header.startsWith('Bearer ') && timingSafeEqual(hash(header.slice(7)), hash(key));
}

export async function GET(request) {
  if (!ready()) return send({ error: 'Live telemetry is awaiting setup.' }, 503);
  if (!authorized(request, process.env.CANE_VIEWER_KEY)) return send({ error: 'Check the dashboard key.' }, 401);
  try {
    const collection = await telemetryCollection();
    const history = await collection.find({}, { projection: { _id: 0 } })
      .sort({ receivedAt: -1, _id: -1 }).limit(6).toArray();
    const latest = history[0];
    return send({ snapshot: latest?.snapshot ?? null, receivedAt: latest?.receivedAt ?? null, history });
  } catch {
    return send({ error: 'Telemetry storage is temporarily unavailable.' }, 502);
  }
}

export async function POST(request) {
  if (!ready()) return send({ error: 'Live telemetry is awaiting setup.' }, 503);
  if (!authorized(request, process.env.CANE_DEVICE_KEY)) return send({ error: 'Unauthorized device.' }, 401);
  const reader = request.body?.getReader();
  if (!reader) return send({ error: 'Expected JSON telemetry.' }, 400);
  let body = '';
  let size = 0;
  const decoder = new TextDecoder();
  let snapshot;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        return send({ error: 'Snapshot exceeds 8 KB.' }, 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    snapshot = sanitize(JSON.parse(body + decoder.decode()));
  } catch {
    return send({ error: 'Invalid telemetry snapshot.' }, 400);
  }
  try {
    const receivedAt = new Date();
    const collection = await telemetryCollection();
    await collection.insertOne({ snapshot, receivedAt });
    return send({ ok: true, receivedAt });
  } catch {
    return send({ error: 'Telemetry storage is temporarily unavailable.' }, 502);
  }
}
