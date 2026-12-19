'use client';

import { useEffect, useState } from 'react';

const demo = [
  { distanceCm: 218, alert: 'clear', detections: [
    { label: 'person', confidence: .92, box: [.30,.13,.54,.85] },
    { label: 'bicycle', confidence: .81, box: [.53,.47,.84,.86] },
  ] },
  { distanceCm: 128, alert: 'caution', detections: [
    { label: 'person', confidence: .95, box: [.28,.09,.58,.92] },
    { label: 'bicycle', confidence: .83, box: [.56,.45,.90,.89] },
  ] },
  { distanceCm: 65, alert: 'stop', detections: [
    { label: 'person', confidence: .97, box: [.20,.05,.62,.97] },
  ] },
  { distanceCm: 186, alert: 'clear', detections: [
    { label: 'person', confidence: .89, box: [.57,.13,.76,.85] },
  ] },
  { distanceCm: null, alert: 'unknown', detections: [] },
  { distanceCm: 238, alert: 'clear', detections: [] },
];
const labels = { clear: 'Range above threshold', caution: 'Obstacle nearby', stop: 'Close obstacle', unknown: 'Range unknown' };
const icons = {
  cane: <><path d="M7 21l8-13a3 3 0 10-5-3"/><path d="M4 18l5 3M17 5h3m-2-2v4"/></>,
  pulse: <path d="M2 12h5l3-7 4 14 3-7h5"/>,
  camera: <><rect x="2.5" y="6" width="19" height="13" rx="3"/><circle cx="12" cy="12.5" r="3"/><path d="M8 6l1-2h6l1 2"/></>,
  range: <><path d="M2 14v5M22 14v5M2 16h20M7 14v2m5-2v2m5-2v2M12 5v3m-4 2a6 6 0 018 0"/></>,
  gps: <><path d="M12 22s7-7 7-12a7 7 0 10-14 0c0 5 7 12 7 12z"/><circle cx="12" cy="10" r="2.3"/></>,
  sound: <><path d="M10 5l-5 4H2v6h3l5 4zM14 9a4 4 0 010 6m3-9a8 8 0 010 12"/></>,
};

function Icon({ name }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}
function pretty(value) {
  if (!value) return '—';
  return value[0].toUpperCase() + value.slice(1);
}
function time(value) {
  return value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
}
function milliseconds(value) {
  return value == null ? '—' : `${Math.round(value)} ms`;
}
function seconds(value) {
  return value == null ? '—' : `${(value / 1000).toFixed(1)} s`;
}
function gpsPosition(latitude, longitude) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
    : 'No fix';
}
function cameraStatus(visionState, detections) {
  if (visionState === 'ready') {
    const objects = [...new Set(detections.map((item) => item.label))];
    return objects.length ? `Object detected: ${objects.join(', ')}` : 'No object detected';
  }
  if (visionState === 'disabled') return 'Object detection disabled';
  if (visionState === 'starting') return 'Object detection starting';
  return 'Camera detection unavailable';
}
function speakerStatus(audioState) {
  // The Pi reports "error" when a playback attempt fails; speech output remains enabled/configured.
  return audioState && audioState !== 'disabled' ? 'Enabled' : 'Disabled';
}
function Status({ label, value }) {
  return <div className="statusRow"><span>{label}</span><strong>{value}</strong></div>;
}
const histories = [
  { title: 'Distance history', columns: [
    ['Distance', (row) => row.distanceCm == null ? '—' : `${row.distanceCm.toFixed(1)} cm`],
    ['Sample interval', (row) => milliseconds(row.rangeIntervalMs)],
    ['Obstacle state', (row) => labels[row.alert]],
  ] },
  { title: 'GPS history', columns: [
    ['Fix status', (row) => pretty(row.gpsState)],
    ['Coordinates', (row) => gpsPosition(row.gpsLatitude, row.gpsLongitude)],
    ['Message interval', (row) => milliseconds(row.gpsIntervalMs)],
    ['First fix', (row) => seconds(row.gpsFirstFixMs)],
  ] },
  { title: 'Camera history', columns: [
    ['Capture', (row) => milliseconds(row.cameraCaptureMs)],
    ['Vision state', (row) => pretty(row.visionState)],
    ['Inference', (row) => milliseconds(row.inferenceMs)],
    ['Analyzed frame age', (row) => seconds(row.inferenceAgeMs)],
    ['Detections', (row) => row.detections.map((object) =>
      `${object.label} (${Math.round(object.confidence * 100)}%)`).join(', ') || '—'],
  ] },
  { title: 'Speaker history', columns: [
    ['Obstacle state', (row) => labels[row.alert]],
    ['Camera state', (row) => cameraStatus(row.visionState, row.detections)],
    ['Spoken message', (row) => row.audioMessage || '—'],
    ['Speaker', (row) => speakerStatus(row.audioState)],
  ] },
];

function History({ title, columns, rows, simulated }) {
  return <details className="panel activity">
    <summary>{title} <span className="tag">{rows.length} readings</span></summary>
    {rows.length ? <div className="scroll"><table>
      <thead><tr><th scope="col">Update</th>{columns.map(([label]) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={`${row.time}-${index}`}>
        <td>{simulated ? row.time : time(row.time)}</td>
        {columns.map(([label, render]) => <td key={label}>{render(row)}</td>)}
      </tr>)}</tbody>
    </table></div> : <p className="emptyTable">No readings received yet.</p>}
  </details>;
}

function createDemo(index) {
  const item = demo[index % demo.length];
  return {
    ...item, source: 'bench', rangeState: item.distanceCm === null ? 'unavailable' : 'ready',
    visionState: 'ready', inferenceMs: 278 + (index % 11) * 5, gpsState: 'fixed',
    audioState: 'enabled', routeState: 'ready', remainingM: Math.max(640, 1250 - index * 14),
    etaSec: Math.max(470, 940 - index * 8),
    warnCm: 150, stopCm: 80,
  };
}

export default function Dashboard() {
  const [mode, setMode] = useState('live');
  const [frame, setFrame] = useState(0);
  const [paused, setPaused] = useState(false);
  const [inputKey, setInputKey] = useState('');
  const [viewerKey, setViewerKey] = useState('');
  const [live, setLive] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [events, setEvents] = useState([]);
  const [lastSeen, setLastSeen] = useState(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    try {
      const savedKey = sessionStorage.getItem('cane-dashboard-viewer-key');
      if (savedKey) {
        setInputKey(savedKey);
        setViewerKey(savedKey);
      }
    } catch {
      // The dashboard remains usable when browser storage is unavailable.
    }
  }, []);

  useEffect(() => {
    if (mode !== 'demo' || paused) return;
    const timer = setInterval(() => setFrame((index) => index + 1), 4500);
    return () => clearInterval(timer);
  }, [mode, paused]);

  useEffect(() => {
    if (mode !== 'live' || !viewerKey) return;
    let active = true;
    let timer;
    const controller = new AbortController();
    async function poll() {
      try {
        const response = await fetch('/api/telemetry', {
          cache: 'no-store', headers: { Authorization: `Bearer ${viewerKey}` }, signal: controller.signal,
        });
        const data = await response.json();
        if (!active) return;
        if (!response.ok) throw new Error(data.error || 'Could not read telemetry.');
        setError('');
        setNow(Date.now());
        setLive(data.snapshot);
        setLastSeen(data.receivedAt || null);
        setEvents(data.history.map(({ receivedAt, snapshot }) => ({ time: receivedAt, ...snapshot })));
      } catch (failure) {
        if (active) {
          setError(failure.message);
          setLive(null);
        }
      } finally {
        if (active) timer = setTimeout(poll, 3000);
      }
    }
    poll();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [mode, viewerKey]);

  useEffect(() => {
    if (mode !== 'live' || !viewerKey) return;
    const controller = new AbortController();
    let timer;
    async function pollCamera() {
      try {
        const response = await fetch('/api/telemetry?view=camera', {
          cache: 'no-store', headers: { Authorization: `Bearer ${viewerKey}` },
          signal: controller.signal,
        });
        const frame = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setPreview(frame?.jpeg ? frame : null);
      } catch {
        if (!controller.signal.aborted) setPreview(null);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(pollCamera, 1000);
      }
    }
    pollCamera();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [mode, viewerKey]);

  const sample = mode === 'demo' ? createDemo(frame) : live;
  const stale = Boolean(mode === 'live' && live && now - Date.parse(lastSeen) > 55000);
  const current = stale ? null : sample;
  const activity = mode === 'demo' ? Array.from({ length: Math.min(6, frame + 1) },
    (_, index) => ({ ...createDemo(frame - index), time: 'Frame ' + (frame - index + 1) })) : events;
  const alert = current?.alert ?? 'unknown';
  const detections = mode === 'live' && preview
    ? preview.detections ?? []
    : current?.detections ?? [];
  const visionState = mode === 'live' && preview
    ? preview.visionState
    : current?.visionState;
  const detectionState = cameraStatus(visionState, detections);
  const detectionsText = detections.map((object) =>
    `${object.label} ${Math.round(object.confidence * 100)}%`).join(' · ');
  const stage = mode === 'demo' ? 'Simulated feed' : stale ? 'Connection stale' :
    current ? current.source === 'bench' ? 'Bench device online' : 'Cane online' :
    error ? 'Connection error' : viewerKey ? 'Waiting for device' : 'Live disconnected';

  return <main className="shell">
    <header className="topbar">
      <div className="brand"><span className="brandMark"><Icon name="cane"/></span> Cane Monitor</div>
      <div className="connection"><i className={current ? 'online' : ''}/>{stage}</div>
    </header>

    <section className="heading">
      <div><h1>Mobility dashboard</h1><p>Vision, obstacle sensing and navigation from the smart cane.</p></div>
      <div className="mode" aria-label="Telemetry source">
        <button onClick={() => { setPreview(null); setMode('demo'); }} aria-pressed={mode === 'demo'}>Demo</button>
        <button onClick={() => setMode('live')} aria-pressed={mode === 'live'}>Live device</button>
      </div>
    </section>

    {mode === 'live' && <form className="connectForm" onSubmit={(event) => {
      event.preventDefault();
      const nextKey = inputKey.trim();
      if (!nextKey || nextKey === viewerKey) return;
      try {
        sessionStorage.setItem('cane-dashboard-viewer-key', nextKey);
      } catch {
        // Keep the key in component state if session storage is unavailable.
      }
      setLive(null);
      setPreview(null);
      setLastSeen(null);
      setEvents([]);
      setError('');
      setViewerKey(inputKey.trim());
    }}>
      <label htmlFor="key">Dashboard key</label>
      <p className="connectHint">Live readings reconnect automatically in this browser session after you connect once.</p>
      <input id="key" type="password" value={inputKey} onChange={(event) => setInputKey(event.target.value)} autoComplete="off" required />
      <button type="submit">Connect</button>
      {viewerKey && <button type="button" className="secondary" onClick={() => {
        try {
          sessionStorage.removeItem('cane-dashboard-viewer-key');
        } catch {
          // Ignore unavailable browser storage.
        }
        setViewerKey(''); setInputKey(''); setLive(null); setPreview(null); setLastSeen(null); setEvents([]); setError('');
      }}>Disconnect</button>}
      {error && <span role="alert" className="formError">{error}</span>}
    </form>}

    <section className="metrics" aria-label="Current readings">
      <article className={`metric ${alert}`}>
        <div><Icon name="range"/> Obstacle distance</div>
        <strong>{current?.distanceCm == null ? '—' : <>{current.distanceCm.toFixed(1)} <small>cm</small></>}</strong>
        <span>{labels[alert]}</span>
        <span>Sample interval {milliseconds(current?.rangeIntervalMs)}</span>
      </article>
      <article className="metric gpsMetric">
        <div><Icon name="gps"/> GPS</div>
        <strong>{current ? gpsPosition(current.gpsLatitude, current.gpsLongitude) : '—'}</strong>
        <span>{pretty(current?.gpsState)} · NMEA interval {milliseconds(current?.gpsIntervalMs)}</span>
        <span>First fix after service start {seconds(current?.gpsFirstFixMs)}</span>
      </article>
      <article className="metric">
        <div><Icon name="camera"/> Camera vision</div>
        <strong className="cameraMetricValue">{detections.length ? `${detections.length} detected` : detectionState}</strong>
        <span>{detectionState}</span>
        <span>Frame capture {milliseconds(current?.cameraCaptureMs)}</span>
        <span>Inference {milliseconds(preview?.inferenceMs ?? current?.inferenceMs)}</span>
        <span>Analyzed frame age {seconds(preview?.inferenceAgeMs ?? current?.inferenceAgeMs)}</span>
      </article>
      <article className="metric">
        <div><Icon name="sound"/> Speaker output</div>
        <strong>{speakerStatus(current?.audioState)}</strong>
      </article>
    </section>

    <section className="panel vision">
      <div className="panelHeading">
        <div><h2>{mode === 'demo' ? 'Vision demo' : 'Live camera'}</h2>
          <p>{mode === 'demo' ? 'Simulated detections' : `${preview ? `Latest frame received at ${time(preview.receivedAt)}` : 'Waiting for a USB camera frame'} · ${detectionState}`}</p>
        </div>
        {mode === 'demo' && <button className="secondary" onClick={() => setPaused(!paused)}>{paused ? 'Resume demo' : 'Pause demo'}</button>}
      </div>
      {mode === 'live' && viewerKey && preview
        ? <div className="cameraViews">
          {preview.inferenceJpeg && <div className="analyzedView">
            <div className="analysisHeading">
              <h3 className="cameraViewTitle">YOLOv8n analyzed frame · bounding boxes</h3>
              <span className={preview.inferenceAgeMs > 30000 ? 'analysisAgeWarning' : ''}>
                {preview.inferenceAgeMs > 30000 ? 'STALE result · ' : ''}
                Captured {seconds(preview.inferenceAgeMs)} ago · inference {milliseconds(preview.inferenceMs)}
              </span>
            </div>
            <div className="liveCameraFrame">
              <img className="liveCamera" src={`data:image/jpeg;base64,${preview.inferenceJpeg}`} alt="Camera frame used for the latest object detection"/>
              <div className="liveDetectionBoxes" aria-hidden="true">
                {detections.map(({ box, label, confidence }, index) => {
                  const [left, top, right, bottom] = box;
                  return <div key={`${label}-${index}`} className={`box box${index % 3}`} style={{
                    left: left * 100 + '%', top: top * 100 + '%',
                    width: (right - left) * 100 + '%', height: (bottom - top) * 100 + '%',
                  }}><span>{label} {Math.round(confidence * 100)}%</span></div>;
                })}
              </div>
            </div>
          </div>}
          <div>
            <h3 className="cameraViewTitle">Latest live camera stream</h3>
            <img className="liveCamera" src={`data:image/jpeg;base64,${preview.jpeg}`} alt="Latest live view from the smart cane camera"/>
          </div>
        </div>
        : <div className="frame">
          {mode === 'demo' && detections.map(({ box, label, confidence }, index) => {
            const [left, top, right, bottom] = box;
            return <div key={`${label}-${index}`} className={`box box${index % 3}`} style={{
              left: left * 100 + '%', top: top * 100 + '%',
              width: (right - left) * 100 + '%', height: (bottom - top) * 100 + '%',
            }}><span>{label} {Math.round(confidence * 100)}%</span></div>;
          })}
          {(mode === 'live' || !detections.length) &&
            <span className="emptyFrame">{mode === 'demo' ? 'No simulated detections' : 'No recent camera frame'}</span>}
        </div>}
      <div className="frameFoot"><span>{mode === 'live' ? `${detectionState}${detectionsText ? ` · ${detectionsText}` : ''}` : detectionsText || detectionState}</span>
        <span>{lastSeen && mode === 'live' ? `Sensors updated ${time(lastSeen)}` : ''}</span></div>
    </section>

    {histories.map((history) => <History key={history.title} {...history} rows={activity} simulated={mode === 'demo'}/>)}
    <footer><span>Smart cane prototype</span><span>{current ? `Thresholds / caution ≤ ${current.warnCm} cm / stop ≤ ${current.stopCm} cm` : 'Thresholds reported by the device'}</span></footer>
  </main>;
}
