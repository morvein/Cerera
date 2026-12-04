// Localized interface
import { t, useLanguage } from "./i18n";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { CircleDot, LocateFixed, Minus, Plus } from 'lucide-react';
import type { CaseItem, Point } from './api';
import { clampCasePoint, stepCasePhysics, type CaseParticle } from './casePhysics';
import type { RegisterGraphSave } from './graph/useGraphSave';
import './case-map.css';

type Drag = { id: string; startX: number; startY: number; origin: Point; moved: boolean };
type Camera = { x: number; y: number; zoom: number };
const folderColors = ['#b49a6b', '#7f9e91', '#889bb4', '#ab8eac', '#b68b79', '#a6a6a2'];
function folderColor(folder: string) {
  let hash = 0;
  for (const character of folder) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return folderColors[hash % folderColors.length];
}

export function CaseMap({ items, visibleIds, selectedId, onSelect, onOpen, onMoveMany, onCreate, filtered, filters, registerSave, reducedMotion, subcases = false }: {
  items: CaseItem[]; visibleIds: Set<string>; selectedId: string | null; onSelect: (item: CaseItem | null) => void;
  onOpen: (item: CaseItem) => void; onMoveMany: (positions: (Point & { id: string })[]) => Promise<void>;
  onCreate: () => void; filtered: boolean; filters: ReactNode; registerSave: RegisterGraphSave; reducedMotion: boolean;
  subcases?: boolean;
}) {
  const language=useLanguage();
  const surface = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<string, HTMLButtonElement>());
  const bodies = useRef<CaseParticle[]>([]);
  const bodiesById = useRef(new Map<string, CaseParticle>());
  const saved = useRef(new Map<string, Point>());
  const callbacks = useRef({ onMoveMany });
  callbacks.current = { onMoveMany };
  const visible = useRef(visibleIds);
  visible.current = visibleIds;
  const drag = useRef<Drag | null>(null);
  const pan = useRef<{ x: number; y: number; camera: Camera; moved: boolean } | null>(null);
  const ignoreClick = useRef(false);
  const frame = useRef<number | null>(null);
  const cameraFrame = useRef<number | null>(null);
  const size = useRef({ width: 800, height: 600 });
  const dirty = useRef(false);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const [running, setRunning] = useState(false);
  const [physics, setPhysics] = useState(true);
  const [repulsion, setRepulsion] = useState(50);
  const [gravity, setGravity] = useState(20);
  const [grouping, setGrouping] = useState(false);
  const [colorBy, setColorBy] = useState('status');
  const [labels, setLabels] = useState(true);
  const [dotSize, setDotSize] = useState(subcases ? 18 : 10);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const cameraRef = useRef(camera);
  const settings = useRef({ physics, repulsion, gravity, grouping, dotSize, reducedMotion });
  const settingsReady = useRef(false);
  settings.current = { physics, repulsion, gravity, grouping, dotSize, reducedMotion };
  const visibleKey = [...visibleIds].sort().join('|');

  function paint() {
    for (const body of bodies.current) {
      const element = elements.current.get(body.id);
      if (element) {
        const x = `${body.x}%`, y = `${body.y}%`;
        if (element.style.left !== x) element.style.left = x;
        if (element.style.top !== y) element.style.top = y;
      }
    }
  }

  function commit() {
    // Save a complete settled layout in one transaction, never once per animation frame.
    const work = saving.current.catch(() => {}).then(async () => {
      if (!dirty.current) return;
      const positions = bodies.current.filter(body => {
        const previous = saved.current.get(body.id);
        return !previous || Math.hypot(body.x - previous.x, body.y - previous.y) > .005;
      }).map(({ id, x, y }) => ({ id, x, y }));
      if (!positions.length) { dirty.current = false; return; }
      await callbacks.current.onMoveMany(positions);
      for (const position of positions) saved.current.set(position.id, position);
      dirty.current = bodies.current.some(body => {
        const previous = saved.current.get(body.id);
        return !previous || Math.hypot(body.x - previous.x, body.y - previous.y) > .005;
      });
    });
    saving.current = work;
    return work;
  }

  function stop() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    for (const body of bodies.current) { body.vx = 0; body.vy = 0; body.homeX = body.x; body.homeY = body.y; }
    setRunning(false);
  }

  function wake() {
    if (!settings.current.physics || settings.current.reducedMotion || frame.current !== null) return;
    let previous = 0, accumulator = 0, ticks = 0, calm = 0;
    setRunning(true);
    const tick = (time: number) => {
      if (!settings.current.physics || settings.current.reducedMotion) { stop(); void commit().catch(() => {}); return; }
      accumulator += previous ? Math.min(time - previous, 64) : 1000 / 60;
      previous = time;
      const active = bodies.current.filter(body => visible.current.has(body.id));
      let speed = Infinity;
      while (accumulator >= 1000 / 60) {
        const config = settings.current;
        speed = stepCasePhysics(active, size.current.width, size.current.height,
          { repulsion: config.repulsion, gravity: config.gravity, grouping: config.grouping, radius: config.dotSize / 2 }, drag.current?.moved ? drag.current.id : null);
        accumulator -= 1000 / 60;
        ticks++;
      }
      paint();
      calm = speed < .035 ? calm + 1 : 0;
      if (!drag.current && (calm > 15 || ticks > 420)) {
        stop(); void commit().catch(() => {}); return;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }

  useEffect(() => {
    const previous = new Map(bodies.current.map(body => [body.id, body]));
    bodies.current = items.map(item => {
      const body = previous.get(item.id);
      if (body) { body.folder = item.folder ?? ''; return body; }
      const point = clampCasePoint(item);
      saved.current.set(item.id, point);
      return { id: item.id, ...point, vx: 0, vy: 0, homeX: point.x, homeY: point.y, folder: item.folder ?? '' };
    });
    bodiesById.current = new Map(bodies.current.map(body => [body.id, body]));
    paint();
  }, [items]);

  useEffect(() => { stop(); void commit().catch(() => {}); }, [visibleKey]);
  useEffect(() => {
    if (reducedMotion) { stop(); void commit().catch(() => {}); }
  }, [reducedMotion]);
  useEffect(() => {
    if (!settingsReady.current) { settingsReady.current = true; return; }
    if (physics && !reducedMotion && bodies.current.length > 1) { dirty.current = true; wake(); }
    else { stop(); void commit().catch(() => {}); }
  }, [physics, repulsion, gravity, grouping, dotSize]);
  useEffect(() => {
    const unregister = registerSave(async () => {
      stop();
      try { await commit(); return true; } catch { return false; }
    });
    return () => {
      unregister();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (cameraFrame.current !== null) cancelAnimationFrame(cameraFrame.current);
      void commit().catch(() => {});
    };
  }, [registerSave]);
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => { size.current = { width: entry.contentRect.width, height: entry.contentRect.height }; });
    observer.observe(element);
    const wheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest('.case-map-controls, .case-map-camera')) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const current = cameraRef.current;
      const zoom = Math.min(3, Math.max(.4, current.zoom * Math.exp(-event.deltaY * .0015)));
      const x = event.clientX - rect.left - rect.width / 2, y = event.clientY - rect.top - rect.height / 2;
      updateCamera({ zoom, x: x - (x - current.x) * zoom / current.zoom, y: y - (y - current.y) * zoom / current.zoom });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => { observer.disconnect(); element.removeEventListener('wheel', wheel); };
  }, []);

  function updateCamera(next: Camera) {
    cameraRef.current = next;
    if (cameraFrame.current !== null) return;
    cameraFrame.current = requestAnimationFrame(() => {
      cameraFrame.current = null;
      setCamera(cameraRef.current);
    });
  }
  function start(event: PointerEvent<HTMLButtonElement>, item: CaseItem) {
    if (event.button !== 0) return;
    const body = bodiesById.current.get(item.id);
    if (!body) return;
    ignoreClick.current = false;
    drag.current = { id: item.id, startX: event.clientX, startY: event.clientY, origin: { x: body.x, y: body.y }, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.startX, dy = event.clientY - current.startY;
    if (!current.moved && Math.hypot(dx, dy) < 4) return;
    const body = bodiesById.current.get(current.id);
    if (!body) return;
    current.moved = true;
    const point = clampCasePoint({ x: current.origin.x + dx / size.current.width * 100 / cameraRef.current.zoom, y: current.origin.y + dy / size.current.height * 100 / cameraRef.current.zoom });
    Object.assign(body, point, { homeX: point.x, homeY: point.y, vx: 0, vy: 0 });
    dirty.current = true;
    paint(); wake();
  }
  function finish(cancelled = false) {
    const current = drag.current;
    if (!current) return;
    if (current.moved) {
      ignoreClick.current = true;
      const body = bodiesById.current.get(current.id);
      if (body && cancelled) Object.assign(body, current.origin, { homeX: current.origin.x, homeY: current.origin.y });
      void commit().catch(() => {});
    }
    drag.current = null;
    paint();
  }
  function changeForces(action: () => void) { stop(); action(); }

  const shown = useMemo(() => items.filter(item => visibleIds.has(item.id)), [items, visibleIds]);
  // Camera updates resize the world and its drawing sizes without rebuilding case buttons.
  const nodes = useMemo(() => shown.map(item => {
          const body = bodiesById.current.get(item.id) ?? item;
          const color = colorBy === 'folder' && item.folder ? folderColor(item.folder) : colorBy === 'status' ? item.status === 'completed' ? 'var(--case-map-completed)' : item.status === 'archived' ? 'var(--case-map-archived)' : 'var(--case-map-node)' : 'var(--case-map-node)';
          return <button key={item.id} ref={element => { if (element) elements.current.set(item.id, element); else elements.current.delete(item.id); }}
            className={`map-node node-${item.status}${labels ? '' : ' hide-label'}`} style={{ left: `${body.x}%`, top: `${body.y}%`, '--case-node-color': color } as CSSProperties}
            data-case-id={item.id} aria-label={t("Map case {0}", item.title)} aria-pressed={selectedId === item.id} title={item.title}
            onPointerDown={event => start(event, item)} onPointerMove={move} onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)}
            onClick={event => { if (!ignoreClick.current || event.detail === 0) onSelect(item); ignoreClick.current = false; }} onDoubleClick={() => onOpen(item)}
            onKeyDown={event => {
              const offsets: Record<string, Point> = { ArrowLeft: { x: -2, y: 0 }, ArrowRight: { x: 2, y: 0 }, ArrowUp: { x: 0, y: -2 }, ArrowDown: { x: 0, y: 2 } };
              const offset = offsets[event.key];
              const particle = bodiesById.current.get(item.id);
              if (offset && particle) {
                event.preventDefault();
                const point = clampCasePoint({ x: particle.x + offset.x, y: particle.y + offset.y });
                Object.assign(particle, point, { homeX: point.x, homeY: point.y });
                dirty.current = true; paint(); wake(); void commit().catch(() => {});
              }
            }}><span className="node-dot" aria-hidden="true"><span /></span><span className="node-label">{item.title}</span></button>;
        }), [shown, colorBy, labels, selectedId, onSelect, onOpen, language]);
  return <section className="panel map-panel case-map" aria-label={subcases ? t("Subcase map") : t("Investigation map")} data-running={running}>
    <h2 className="visually-hidden">{t("Case map")}</h2>
    <div ref={surface} className="map-surface case-map-surface" onPointerDown={event => {
      if (event.button !== 0 || (event.target as HTMLElement).closest('button, .case-map-controls')) return;
      pan.current = { x: event.clientX, y: event.clientY, camera: cameraRef.current, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      const current = pan.current;
      if (!current) return;
      const dx = event.clientX - current.x, dy = event.clientY - current.y;
      if (Math.hypot(dx, dy) > 3) current.moved = true;
      if (current.moved) updateCamera({ ...current.camera, x: current.camera.x + dx, y: current.camera.y + dy });
    }} onPointerUp={() => {
      if (pan.current && !pan.current.moved) onSelect(null);
      pan.current = null;
    }} onPointerCancel={() => { pan.current = null; }}>
      <div className="case-map-world" style={{
        left: `calc(${(1 - camera.zoom) * 50}% + ${camera.x}px)`, top: `calc(${(1 - camera.zoom) * 50}% + ${camera.y}px)`,
        width: `${camera.zoom * 100}%`, height: `${camera.zoom * 100}%`,
        '--case-map-zoom': camera.zoom, '--case-dot-size': `${dotSize}px`,
      } as CSSProperties}>
        {nodes}
      </div>
      {!shown.length && <div className="map-empty">
        <div className="map-empty-mark" aria-hidden="true"><CircleDot size={24} strokeWidth={1.35} /></div>
        <h3>{filtered ? t("No cases match") : t("Your map is empty")}</h3>
        <p>{filtered ? t("Choose another status or clear the search.") : subcases ? t("Create a subcase to add a separate bubble to this case.") : t("Create an investigation to place it on the map.")}</p>
        {!filtered && <button className="secondary small" onClick={onCreate}><Plus size={15} /> {subcases ? t("Create subcase") : t(" Create investigation")}</button>}
      </div>}
      <div className="case-map-controls" aria-label={t("Map controls")}>
        <details><summary>{t("Filters")}{filtered && <i />}</summary><div className="case-map-control-body">{filters}</div></details>
        <details><summary>{t("Groups")}</summary><div className="case-map-control-body">
          <label>{t("Color by")}<select aria-label={t("Map color by")} value={colorBy} onChange={event => setColorBy(event.target.value)}><option value="status">{t("Status")}</option><option value="folder">{t("Folder")}</option><option value="none">{t("None")}</option></select></label>
          <label className="map-check"><input type="checkbox" checked={grouping} onChange={event => changeForces(() => setGrouping(event.target.checked))} /> {t(" Cluster by folder")}</label>
        </div></details>
        <details><summary>{t("Display")}</summary><div className="case-map-control-body">
          <label className="map-check"><input type="checkbox" checked={labels} onChange={event => setLabels(event.target.checked)} /> {t(" Show labels")}</label>
          <label>{t("Node size")}<input aria-label={t("Map node size")} type="range" min="6" max="20" value={dotSize} onChange={event => setDotSize(Number(event.target.value))} /></label>
        </div></details>
        <details><summary>{t("Forces")}</summary><div className="case-map-control-body">
          <label className="map-check"><input type="checkbox" checked={physics && !reducedMotion} disabled={reducedMotion} onChange={event => { changeForces(() => setPhysics(event.target.checked)); void commit().catch(() => {}); }} /> {t(" Enable physics")}</label>
          <label>{t("Repulsion")}<input aria-label={t("Map repulsion")} type="range" min="0" max="100" value={repulsion} onChange={event => changeForces(() => setRepulsion(Number(event.target.value)))} /></label>
          <label>{t("Center force")}<input aria-label={t("Map center force")} type="range" min="0" max="100" value={gravity} onChange={event => changeForces(() => setGravity(Number(event.target.value)))} /></label>
          <button type="button" disabled={!physics || reducedMotion || shown.length < 2} onClick={() => { dirty.current = true; wake(); }}>{t("Settle layout")}</button>
        </div></details>
      </div>
      <span className="case-map-count">{subcases ? <>{t("Subcases")}: {shown.length}</> : <>{shown.length} {shown.length === 1 ? t("case") : t("cases")}</>}</span>
      <div className="case-map-caption"><span className={`simulation-dot${running ? ' active' : ''}`} />{running ? t("Simulating") : t("Drag a case to move the map")}<span className="case-map-open-hint"> {t(" · Double-click to open")}</span></div>
      <div className="case-map-camera" aria-label={t("Map zoom controls")}>
        <button className="icon-button" aria-label={t("Zoom out map")} onClick={() => updateCamera({ ...cameraRef.current, zoom: Math.max(.4, cameraRef.current.zoom / 1.2) })}><Minus size={14} /></button>
        <span>{Math.round(camera.zoom * 100)}%</span>
        <button className="icon-button" aria-label={t("Zoom in map")} onClick={() => updateCamera({ ...cameraRef.current, zoom: Math.min(3, cameraRef.current.zoom * 1.2) })}><Plus size={14} /></button>
        <button className="icon-button" aria-label={t("Reset map view")} onClick={() => updateCamera({ x: 0, y: 0, zoom: 1 })}><LocateFixed size={14} /></button>
      </div>
    </div>
  </section>;
}
