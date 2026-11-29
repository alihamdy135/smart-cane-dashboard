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
function distance(value) {
  return value == null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(2)} km` : `${Math.round(value)} m`;
}
function gpsPosition(latitude, longitude) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
    : 'No fix';
}
function Status({ label, value }) {
  return <div className="statusRow"><span>{label}</span><strong>{value}</strong></div>;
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
        if (active) timer = setTimeout(poll, 6000);
      }
    }
    poll();
    return () => {
      active = false;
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
  const detections = current?.detections ?? [];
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
        <button onClick={() => setMode('demo')} aria-pressed={mode === 'demo'}>Demo</button>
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
        setViewerKey(''); setInputKey(''); setLive(null); setLastSeen(null); setEvents([]); setError('');
      }}>Disconnect</button>}
      {error && <span role="alert" className="formError">{error}</span>}
    </form>}

    <section className="metrics" aria-label="Current readings">
      <article className={`metric ${alert}`}><div><Icon name="range"/> Obstacle distance</div><strong>{current?.distanceCm == null ? '—' : <>{Math.round(current.distanceCm)} <small>cm</small></>}</strong><span>{labels[alert]}</span></article>
      <article className="metric"><div><Icon name="camera"/> Vision inference</div><strong>{current?.inferenceMs == null ? '—' : <>{Math.round(current.inferenceMs)} <small>ms</small></>}</strong><span>{current?.visionState === 'ready' ? 'Latest camera frame' : 'Awaiting camera frame'}</span></article>
      <article className="metric"><div><Icon name="gps"/> Remaining route</div><strong>{distance(current?.remainingM)}</strong><span>{current?.etaSec == null ? 'ETA unavailable' : `ETA ${Math.ceil(current.etaSec / 60)} min`}</span></article>
      <article className="metric"><div><Icon name="sound"/> Audio system</div><strong>{pretty(current?.audioState)}</strong><span>Configured headset output state</span></article>
    </section>

    <div className="panels">
      <section className="panel vision">
        <div className="panelHeading"><div><h2>Vision processing</h2><p>{mode === 'demo' ? 'Simulated camera coordinates' : 'Normalized camera coordinates'}</p></div>
          {mode === 'demo' ? <button className="secondary" onClick={() => setPaused(!paused)}>{paused ? 'Resume demo' : 'Pause demo'}</button> :
            <span className="tag">{pretty(current?.visionState)}</span>}</div>
        <div className="frame" aria-label="Detection viewport">
          {detections.map((object, index) => {
            const [left, top, right, bottom] = object.box;
            return <div key={index} className={`box box${index % 3}`} style={{ left: left * 100 + '%', top: top * 100 + '%', width: (right - left) * 100 + '%', height: (bottom - top) * 100 + '%' }}><span>{object.label} {Math.round(object.confidence * 100)}%</span></div>;
          })}
          {!detections.length && <span className="emptyFrame">{current?.visionState === 'ready' ? 'No detections in this frame' : 'Awaiting camera detections'}</span>}
        </div>
        <div className="frameFoot"><span>{detections.length} {detections.length === 1 ? 'object' : 'objects'}</span><span>{mode === 'demo' ? `Frame ${frame + 1}` : lastSeen ? `Last update ${time(lastSeen)}` : 'No updates yet'}</span></div>
      </section>

      <section className="panel">
        <div className="panelHeading"><div><h2>Device pipeline</h2><p>Input, processing and feedback</p></div></div>
        <div className="pipeline">
          <div className="pipelineStep"><div className="stepIcon"><Icon name="range"/></div><div><h3>Sensor input</h3><Status label="Distance sensor" value={pretty(current?.rangeState)}/><Status label="GPS fix" value={pretty(current?.gpsState)}/><Status label="GPS coordinates" value={gpsPosition(current?.gpsLatitude, current?.gpsLongitude)}/></div></div>
          <div className="pipelineStep"><div className="stepIcon"><Icon name="camera"/></div><div><h3>On-device processing</h3><Status label="Object detector" value={pretty(current?.visionState)}/><Status label="Route status" value={pretty(current?.routeState)}/></div></div>
          <div className="pipelineStep"><div className="stepIcon"><Icon name="sound"/></div><div><h3>User feedback</h3><Status label="Voice output" value={pretty(current?.audioState)}/></div></div>
        </div>
      </section>
    </div>

    <section className="panel activity">
      <div className="panelHeading"><div><h2>Recent snapshots</h2><p>{mode === 'demo' ? 'Demo playback' : 'Latest readings saved to MongoDB'}</p></div><span className="tag">Last {activity.length}</span></div>
      {activity.length ? <div className="scroll"><table><thead><tr><th scope="col">Update</th><th scope="col">Distance</th><th scope="col">Range status</th><th scope="col">Detections</th></tr></thead><tbody>
        {activity.map((item, index) => <tr key={`${item.time}-${index}`}><td>{mode === 'demo' ? item.time : time(item.time)}</td><td>{item.distanceCm == null ? '—' : `${Math.round(item.distanceCm)} cm`}</td><td><span className={`tableStatus ${item.alert}`}>{labels[item.alert]}</span></td><td>{item.detections.map((object) => object.label).join(', ') || '—'}</td></tr>)}
      </tbody></table></div> : <p className="emptyTable">No live snapshots received.</p>}
    </section>
    <footer><span>Smart cane prototype</span><span>{current ? `Thresholds / caution ≤ ${current.warnCm} cm / stop ≤ ${current.stopCm} cm` : 'Thresholds reported by the device'}</span></footer>
  </main>;
}
