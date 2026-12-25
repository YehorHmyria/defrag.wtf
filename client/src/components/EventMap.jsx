import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { RotateCcw, Plus, Minus, Maximize2 } from 'lucide-react';
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force';
import { rng, easeInOut } from '../lib/untangle';
import { palette } from '../lib/theme';
import AsciiBackdrop from './AsciiBackdrop';
import { typeLabel, kindLabel } from '../lib/format';
import { tr, plural } from '../lib/i18n';

const DURATION = 5200; // ms for the full untangle
const DELAY = 350;
const K_MIN = 0.25, K_MAX = 6;
const MONO = '"Geist Mono", "JetBrains Mono", ui-monospace, monospace';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };
const rgba = (c, a) => `rgba(${c.replace(/ /g, ',')},${clamp(a, 0, 1)})`;
const keyOf = (sel) => (sel ? `${sel.type === 'hub' ? 'h' : 'e'}:${sel.id}` : null);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Graph model: hubs (entities) and event dots, laid out to rest by a force simulation (world units).
 * Each node also gets a "tangled" start position for the intro, where a defrag head sweeps across
 * a hairball and pulls it into these clusters.
 */
function buildModel(map) {
  const nodes = [];
  const byKey = new Map();
  for (const h of map.hubs) {
    // small accent dot inside a ring that grows with the number of events (r = ring radius)
    const n = { key: `h:${h.id}`, kind: 'hub', id: h.id, label: h.name, type: h.type, count: h.count, r: 8 + Math.min(5, Math.sqrt(h.count) * 1.1), dot: 3.4 + Math.min(1.4, Math.sqrt(h.count) * 0.3) };
    byKey.set(n.key, n);
    nodes.push(n);
  }
  for (const e of map.events) {
    const n = { key: `e:${e.id}`, kind: 'event', id: e.id, label: e.title, impact: e.max_impact, sources: e.article_count, r: 1.7 + (e.max_impact / 100) * 1.6 };
    byKey.set(n.key, n);
    nodes.push(n);
  }
  const spokes = [];
  for (const e of map.events) for (const h of e.hubs) if (byKey.has(`h:${h}`)) spokes.push({ source: `e:${e.id}`, target: `h:${h}` });
  const bridges = map.links.filter((l) => byKey.has(`h:${l.source}`) && byKey.has(`h:${l.target}`))
    .map((l) => ({ source: `h:${l.source}`, target: `h:${l.target}`, weight: l.weight }));

  const nb = new Map(nodes.map((n) => [n.key, new Set()]));
  for (const l of [...spokes, ...bridges]) { nb.get(l.source).add(l.target); nb.get(l.target).add(l.source); }

  const sim = forceSimulation(nodes)
    .force('spoke', forceLink(spokes).id((d) => d.key).distance(30).strength(0.9))
    .force('bridge', forceLink(bridges).id((d) => d.key).distance(170).strength(0.05))
    .force('charge', forceManyBody().strength((d) => (d.kind === 'hub' ? -700 : -22)).distanceMax(600))
    .force('collide', forceCollide().radius((d) => (d.kind === 'hub' ? 22 : d.r + 3.5)))
    .force('x', forceX(0).strength(0.035))
    .force('y', forceY(0).strength(0.05))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); }
  const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);

  // hairball: three dense knots + strays, in the same box as the final layout
  const rand = rng(7);
  const knots = [[0.3, 0.35], [0.65, 0.6], [0.45, 0.8]];
  for (const n of nodes) {
    let tx, ty;
    if (rand() < 0.72) {
      const [kx, ky] = knots[Math.floor(rand() * knots.length)];
      const a = rand() * Math.PI * 2, r = Math.sqrt(-2 * Math.log(1 - rand())) * 0.11;
      [tx, ty] = [kx + Math.cos(a) * r, ky + Math.sin(a) * r];
    } else {
      [tx, ty] = [0.05 + rand() * 0.9, 0.05 + rand() * 0.9];
    }
    n.tn = clamp(tx, 0.02, 0.98);
    n.tx = minX + n.tn * bw;
    n.ty = minY + clamp(ty, 0.02, 0.98) * bh;
    n.phase = rand() * Math.PI * 2;
    n.wob = 4 + rand() * 7;
  }
  const tangled = [];
  for (const a of nodes) for (let k = 0; k < 2; k++) {
    const b = nodes[Math.floor(rand() * nodes.length)];
    if (b !== a) tangled.push([a, b]);
  }
  return { nodes, byKey, spokes, bridges, nb, sim, box: { minX, minY, bw, bh }, tangled };
}

/**
 * Interactive event map (Obsidian-style): scroll to zoom at the pointer, drag the background to pan,
 * drag a node to move it, hover to light up its neighbours, click a hub or a dot to select it.
 * The view, the selection and "intro already played" are owned by the parent so they can be kept.
 */
const EventMap = ({ map, events, selected, onSelect, view, onViewChange, played, onPlayed, className = '' }) => {
  const panelRef = useRef(null);
  const canvasRef = useRef(null);
  const camRef = useRef(null);
  const tRef = useRef(played ? 1 : 0);
  const hoverRef = useRef(null);
  const dragRef = useRef(null);
  const pointersRef = useRef(new Map());
  const rafRef = useRef(0);
  const animRef = useRef(0);
  const [tip, setTip] = useState(null);
  const [animating, setAnimating] = useState(false);

  const model = useMemo(() => buildModel(map), [map]);
  const eventById = useMemo(() => new Map((events || []).map((e) => [e.id, e])), [events]);
  const selKey = keyOf(selected);
  const selRef = useRef(selKey);
  selRef.current = selKey;

  // canvas size in CSS pixels, measured once per frame (not per node)
  const dimsRef = useRef({ W: 1, H: 1 });
  const measure = () => {
    const r = canvasRef.current?.getBoundingClientRect();
    dimsRef.current = { W: r?.width || 1, H: r?.height || 1 };
    return dimsRef.current;
  };
  const size = () => dimsRef.current;
  const fitCam = useCallback(() => {
    const { W, H } = measure();
    const { minX, minY, bw, bh } = model.box;
    const k = clamp(Math.min(W / (bw + 120), H / (bh + 120)), K_MIN, 2.2);
    return { cx: minX + bw / 2, cy: minY + bh / 2, k };
  }, [model]);

  const toScreen = (x, y) => {
    const { W, H } = size(), c = camRef.current;
    return [(x - c.cx) * c.k + W / 2, (y - c.cy) * c.k + H / 2];
  };
  const toWorld = (sx, sy) => {
    const { W, H } = size(), c = camRef.current;
    return [(sx - W / 2) / c.k + c.cx, (sy - H / 2) / c.k + c.cy];
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !camRef.current) return;
    const { W: rw, H: rh } = measure();
    const rect = { width: rw, height: rh };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    const pal = palette();
    if (panelRef.current) {
      panelRef.current.style.backgroundColor = `rgb(${pal.panel.replace(/ /g, ',')})`;
      panelRef.current.style.color = `rgb(${pal.onPanel.replace(/ /g, ',')})`;
    }
    const fg = pal.onPanel, accent = pal.accent;
    const cam = camRef.current;
    const t = tRef.current;
    const head = -0.2 + 1.4 * easeInOut(t);
    const time = performance.now() / 1000;
    const focus = hoverRef.current || selRef.current;
    const lit = focus && model.nb.has(focus) ? new Set([focus, ...model.nb.get(focus)]) : null;
    const dim = (key) => (lit && !lit.has(key) ? 0.16 : 1);
    const zoomR = Math.sqrt(cam.k);

    // per-node progress and screen position
    const P = new Map();
    for (const n of model.nodes) {
      const p = t >= 1 ? 1 : smooth((head - n.tn) / 0.22);
      const jx = Math.sin(time * 1.1 + n.phase) * n.wob * (1 - p);
      const jy = Math.cos(time * 0.9 + n.phase * 1.3) * n.wob * (1 - p);
      const [sx, sy] = toScreen(n.tx + (n.x - n.tx) * p + jx, n.ty + (n.y - n.ty) * p + jy);
      P.set(n.key, { p, x: sx, y: sy });
    }

    // tangled threads fade as the head passes
    if (t < 1) {
      ctx.lineWidth = 0.7;
      for (const [a, b] of model.tangled) {
        const pa = P.get(a.key), pb = P.get(b.key);
        const alpha = (1 - (pa.p + pb.p) / 2) * 0.28;
        if (alpha < 0.01) continue;
        ctx.strokeStyle = rgba(fg, alpha);
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      }
    }

    // hub-to-hub: dashed, shared stories
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    for (const l of model.bridges) {
      const a = P.get(l.source.key), b = P.get(l.target.key);
      const on = !lit || (lit.has(l.source.key) && lit.has(l.target.key));
      const alpha = Math.min(a.p, b.p) * (on ? 0.55 : 0.07);
      if (alpha < 0.01) continue;
      ctx.strokeStyle = rgba(accent, alpha);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.setLineDash([]);

    // spokes: event to hub
    for (const l of model.spokes) {
      const a = P.get(l.source.key), b = P.get(l.target.key);
      const on = lit && lit.has(l.source.key) && lit.has(l.target.key) && (l.source.key === focus || l.target.key === focus);
      const alpha = Math.min(a.p, b.p) * (on ? 0.85 : lit ? 0.05 : 0.32);
      if (alpha < 0.01) continue;
      ctx.strokeStyle = on ? rgba(accent, alpha) : rgba(fg, alpha);
      ctx.lineWidth = on ? 1.2 : 0.9;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }

    // event dots
    for (const n of model.nodes) {
      if (n.kind !== 'event') continue;
      const s = P.get(n.key);
      const hot = n.key === focus;
      ctx.fillStyle = hot ? rgba(accent, 1) : rgba(fg, (0.45 + 0.5 * s.p) * dim(n.key));
      ctx.beginPath(); ctx.arc(s.x, s.y, n.r * zoomR * (hot ? 1.5 : 1), 0, Math.PI * 2); ctx.fill();
      if (n.key === selRef.current) {
        ctx.strokeStyle = rgba(accent, 0.9); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(s.x, s.y, n.r * zoomR + 5, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // hubs: filled dot + ring
    for (const n of model.nodes) {
      if (n.kind !== 'hub') continue;
      const s = P.get(n.key);
      const d = dim(n.key);
      ctx.fillStyle = s.p > 0.5 ? rgba(accent, (0.4 + 0.6 * s.p) * d) : rgba(fg, (0.45 + 0.5 * s.p) * d);
      ctx.beginPath(); ctx.arc(s.x, s.y, n.dot * zoomR * (0.6 + 0.4 * s.p), 0, Math.PI * 2); ctx.fill();
      if (s.p > 0.35) {
        const ringR = n.r * zoomR * (0.8 + 0.2 * s.p);
        const sel = n.key === selRef.current;
        ctx.strokeStyle = rgba(accent, s.p * 0.9 * d);
        ctx.lineWidth = sel ? 2 : 1;
        ctx.beginPath(); ctx.arc(s.x, s.y, ringR, 0, Math.PI * 2); ctx.stroke();
        if (sel) { ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(s.x, s.y, ringR + 5, 0, Math.PI * 2); ctx.stroke(); }
      }
    }

    // labels in screen space: hubs always, event titles when zoomed in or lit
    ctx.textAlign = 'center';
    for (const n of model.nodes) {
      if (n.kind !== 'hub') continue;
      const s = P.get(n.key);
      if (s.p < 0.6) continue;
      const sel = n.key === selRef.current;
      ctx.font = `${sel ? 700 : 500} 11px ${MONO}`;
      ctx.fillStyle = rgba(fg, ((s.p - 0.6) / 0.4) * (lit && !lit.has(n.key) ? 0.3 : 1));
      ctx.fillText(`${n.label.toUpperCase()} ×${n.count}`, s.x, s.y + n.r * zoomR + 15);
    }
    const titleFade = clamp((cam.k - 1.5) / 0.5, 0, 1);
    ctx.textAlign = 'left';
    ctx.font = `400 10px ${MONO}`;
    for (const n of model.nodes) {
      if (n.kind !== 'event') continue;
      const s = P.get(n.key);
      const near = lit && lit.has(n.key) && focus && focus.startsWith('h:');
      const a = Math.max(titleFade * (lit && !lit.has(n.key) ? 0.2 : 0.75), near && cam.k > 0.9 ? 0.7 : 0) * s.p;
      if (a < 0.03) continue;
      ctx.fillStyle = rgba(fg, a);
      ctx.fillText(cut(n.label, 42), s.x + n.r * zoomR + 5, s.y + 3);
    }

    // the defrag head
    if (t > 0.001 && t < 0.999) {
      const [sx] = toScreen(model.box.minX + head * model.box.bw, 0);
      ctx.strokeStyle = rgba(accent, 0.9);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, rect.height); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = rgba(accent, 1);
      ctx.fillRect(sx - 1, 0, 2, 14);
      ctx.font = `500 10px ${MONO}`;
      ctx.fillText('DEFRAG', sx + 6, 11);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  const requestDraw = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => { rafRef.current = 0; draw(); });
  }, [draw]);

  // the parent stores the view at once (a cheap storage write), so a quick tab switch cannot lose it
  const saveView = useCallback(() => onViewChange?.({ ...camRef.current }), [onViewChange]);

  const play = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    const start = performance.now();
    setAnimating(true);
    const step = (now) => {
      tRef.current = clamp((now - start - DELAY) / DURATION, 0, 1);
      draw();
      if (tRef.current < 1) animRef.current = requestAnimationFrame(step);
      else { setAnimating(false); onPlayed?.(); }
    };
    tRef.current = 0;
    animRef.current = requestAnimationFrame(step);
  }, [draw, onPlayed]);

  // camera, intro, observers; the simulation redraws while it runs (after a node drag)
  useEffect(() => {
    camRef.current = view && Number.isFinite(view.k) ? { ...view } : fitCam();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (played || reduced) tRef.current = 1;
    draw();
    model.sim.on('tick', requestDraw);

    let started = played || reduced;
    const io = new IntersectionObserver(([en]) => {
      if (en.isIntersecting && !started) { started = true; play(); }
    }, { threshold: 0.3 });
    if (panelRef.current) io.observe(panelRef.current);
    const ro = new ResizeObserver(requestDraw);
    if (panelRef.current) ro.observe(panelRef.current);
    const mo = new MutationObserver(requestDraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    document.fonts?.ready.then(requestDraw);
    return () => {
      model.sim.on('tick', null);
      model.sim.stop();
      cancelAnimationFrame(rafRef.current); rafRef.current = 0;
      cancelAnimationFrame(animRef.current);
      io.disconnect(); ro.disconnect(); mo.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  useEffect(() => { requestDraw(); }, [selKey, requestDraw]);

  // wheel zoom needs a non-passive listener to stop the page from scrolling
  const zoomAt = useCallback((sx, sy, k) => {
    const [wx, wy] = toWorld(sx, sy);
    const { W, H } = size();
    const nk = clamp(k, K_MIN, K_MAX);
    camRef.current = { k: nk, cx: wx - (sx - W / 2) / nk, cy: wy - (sy - H / 2) / nk };
    requestDraw();
    saveView();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestDraw, saveView]);
  useEffect(() => {
    const canvas = canvasRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, camRef.current.k * Math.exp(-e.deltaY * 0.0015));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const hitTest = (sx, sy) => {
    const zoomR = Math.sqrt(camRef.current.k);
    let best = null, bestD = Infinity;
    for (const n of model.nodes) {
      const [x, y] = toScreen(n.x, n.y);
      const d = Math.hypot(x - sx, y - sy);
      const reach = n.kind === 'hub' ? n.r * zoomR + 6 : Math.max(7, n.r * zoomR + 4);
      if (d < reach && (d < bestD || (best?.kind === 'event' && n.kind === 'hub'))) { best = n; bestD = d; }
    }
    return best;
  };
  const local = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const onPointerDown = (e) => {
    if (tRef.current < 1) return;
    canvasRef.current.setPointerCapture(e.pointerId);
    const [sx, sy] = local(e);
    pointersRef.current.set(e.pointerId, [sx, sy]);
    if (pointersRef.current.size === 2) {
      const [[ax, ay], [bx, by]] = [...pointersRef.current.values()];
      dragRef.current = { kind: 'pinch', d0: Math.hypot(ax - bx, ay - by), k0: camRef.current.k, moved: true };
      return;
    }
    const node = hitTest(sx, sy);
    dragRef.current = { kind: node ? 'node' : 'pan', node, x0: sx, y0: sy, cam0: { ...camRef.current }, moved: false };
    if (node) { node.fx = node.x; node.fy = node.y; }
  };

  const onPointerMove = (e) => {
    const [sx, sy] = local(e);
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, [sx, sy]);
    const drag = dragRef.current;
    if (drag?.kind === 'pinch' && pointersRef.current.size === 2) {
      const [[ax, ay], [bx, by]] = [...pointersRef.current.values()];
      zoomAt((ax + bx) / 2, (ay + by) / 2, drag.k0 * (Math.hypot(ax - bx, ay - by) / drag.d0));
      return;
    }
    if (drag) {
      if (Math.hypot(sx - drag.x0, sy - drag.y0) > 3) drag.moved = true;
      if (!drag.moved) return;
      if (drag.kind === 'node') {
        const [wx, wy] = toWorld(sx, sy);
        drag.node.fx = wx; drag.node.fy = wy;
        model.sim.alphaTarget(0.25).restart();
      } else {
        camRef.current = { ...drag.cam0, cx: drag.cam0.cx - (sx - drag.x0) / drag.cam0.k, cy: drag.cam0.cy - (sy - drag.y0) / drag.cam0.k };
        requestDraw();
      }
      setTip(null);
      return;
    }
    if (tRef.current < 1) return;
    const node = hitTest(sx, sy);
    const key = node?.key || null;
    canvasRef.current.style.cursor = node ? 'pointer' : 'grab';
    if (key !== hoverRef.current) {
      hoverRef.current = key;
      requestDraw();
    }
    if (!node) { setTip(null); return; }
    const ev = node.kind === 'event' ? eventById.get(node.id) : null;
    setTip({
      x: sx, y: sy,
      title: node.label,
      sub: node.kind === 'hub'
        ? `${kindLabel(node.type)} · ${plural(node.count, 'event')} · ${tr('click to list')}`
        : `${tr('impact')} ${node.impact} · ${plural(node.sources, 'source')}${ev?.event_type ? ` · ${typeLabel(ev.event_type)}` : ''}`,
    });
  };

  const onPointerUp = (e) => {
    pointersRef.current.delete(e.pointerId);
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === 'pinch') { if (pointersRef.current.size === 0) dragRef.current = null; return; }
    dragRef.current = null;
    if (drag.kind === 'node') {
      drag.node.fx = null; drag.node.fy = null;
      model.sim.alphaTarget(0);
      if (!drag.moved) {
        const next = { type: drag.node.kind, id: drag.node.id };
        onSelect(keyOf(next) === selRef.current ? null : next);
      }
    } else if (drag.moved) {
      saveView();
    } else {
      onSelect(null);
    }
  };

  const onPointerLeave = () => {
    if (hoverRef.current) { hoverRef.current = null; requestDraw(); }
    setTip(null);
  };

  const zoomBy = (f) => { const { W, H } = size(); zoomAt(W / 2, H / 2, camRef.current.k * f); };
  const fit = () => { camRef.current = fitCam(); requestDraw(); saveView(); };

  return (
    <div ref={panelRef} className={`relative overflow-hidden select-none ${className}`}>
      <AsciiBackdrop opacity={0.018} hoverBoost={0.09} hoverMax={0.11} />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full touch-none"
        style={{ cursor: 'grab' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
        role="img"
        aria-label={tr('Event map: entities as hubs, their news as dots. Scroll to zoom, drag to pan, click a hub to list its news below.')}
      />

      {tip && (
        <div className="pointer-events-none absolute z-10 max-w-[280px] border border-white/15 bg-black/80 px-2.5 py-1.5 text-[11px] leading-snug text-white"
          style={{ left: Math.min(tip.x + 14, (canvasRef.current?.clientWidth || 600) - 290), top: tip.y + 14 }}>
          <div className="font-medium">{tip.title}</div>
          <div className="mt-0.5 text-white/60">{tip.sub}</div>
        </div>
      )}

      <div className="absolute right-3 top-3 flex flex-col gap-1">
        {[[Plus, () => zoomBy(1.35), tr('Zoom in')], [Minus, () => zoomBy(1 / 1.35), tr('Zoom out')], [Maximize2, fit, tr('Fit to view')], [RotateCcw, play, tr('Replay the defrag animation')]].map(([Icon, fn, label]) => (
          <button key={label} onClick={fn} title={label} aria-label={label} disabled={animating && Icon !== RotateCcw}
            className="flex h-7 w-7 items-center justify-center border border-white/20 bg-black/30 opacity-70 hover:opacity-100 disabled:opacity-30">
            <Icon size={13} />
          </button>
        ))}
      </div>
      <div className="pointer-events-none absolute left-4 bottom-3 right-14 text-[10px] uppercase opacity-60" style={{ letterSpacing: '0.18em' }}>
        {animating ? tr('dots = news · lines = noise') : tr('hubs = entities · dots = news · dashed = shared stories · scroll to zoom · drag to pan')}
      </div>
    </div>
  );
};

export default EventMap;
