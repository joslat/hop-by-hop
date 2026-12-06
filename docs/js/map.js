// The map: the graph as read back from the store, and a query's paths lighting one hop at a time.
//
// Three canvases lie on top of each other. Base: every relationship, faint, and every node, as a dot. Lit: the
// hops that have completed. Motion: the hop in flight. A relationship is drawn lit only if the hop model holds
// it, and nothing is drawn that is not a node or a relationship of the store, except a graticule every 30
// degrees and the outline of the projection.
import { circleLayout, labelSide, nodeName, PER_RING } from './layout.js';
import { HOP_STEPS, hopColorIn, SURFACE } from './palette.js';
import { project, projectedArc, X_MAX, Y_MAX } from './projection.js';

const CHROME = {
  light: { surface: SURFACE.light, grid: '#e7e7e7', ink: '#191919', faint: '#666666' },
  dark: { surface: SURFACE.dark, grid: '#2a2f37', ink: '#efefef', faint: '#9c9c9c' },
};
export { HOP_STEPS };
const scheme = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
/** The colour of a hop (1 is the first) in the current colour scheme (palette.js). */
export const hopColor = (hop) => hopColorIn(scheme(), hop);

/** The most nodes the page places by itself, on circles, when the store gives no position. The rest are not drawn. */
export const MOST_PLACED = 2000;

const FADE_ABOVE = 6000;      // a hop with more steps than this fades in whole instead of travelling
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export class GraphMap {
  /**
   * @param root      an element the map fills
   * @param describe  (node, firstReachedHop | undefined) → lines of text for the tooltip
   * @param onState   called with { hop, hops, playing, done, fading } whenever the lighting moves on
   * @param onPick    called with a node when it is pressed without a drag
   */
  constructor(root, { describe, onState, onPick } = {}) {
    this.root = root; this.describe = describe; this.onState = onState; this.onPick = onPick; this.follow = false; this.held = false;
    root.classList.add('map');
    this.layers = ['base', 'lit', 'motion'].map((name) => { const c = document.createElement('canvas'); c.className = `layer ${name}`; root.append(c); return c; });
    [this.base, this.lit, this.motion] = this.layers.map((c) => c.getContext('2d'));
    this.tip = document.createElement('div'); this.tip.className = 'tip'; this.tip.hidden = true; this.tip.setAttribute('role', 'tooltip'); root.append(this.tip);
    this.pos = new Map(); this.arcs = new Map(); this.nodes = new Map(); this.connected = new Set();
    this.kind = 'geographic'; this.small = false; this.named = false; this.labelled = false; this.tall = false; this.bounds = { x0: -X_MAX, x1: X_MAX, y0: -Y_MAX, y1: Y_MAX };
    this.view = { scale: 1, tx: 0, ty: 0 }; this.moved = false;
    this.model = null; this.elements = null; this.shown = 0; this.maxPaths = 1;
    this.anim = { hop: 0, t: 0, playing: false, raf: 0, last: 0, speed: 1 };
    this.pops = []; this.frames = []; this.baseMs = 0; this.fill = null;
    new ResizeObserver(() => this.#resize()).observe(root);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.redraw());
    this.#pointer();
    this.#resize();
  }

  // ---- Size and view ----------------------------------------------------------------------------------------

  #resize() {
    const width = Math.max(200, this.root.clientWidth);
    // A map has the proportions of its projection. A diagram is given more height: its names stand around it.
    const height = Math.round(Math.min(640, Math.max(200, this.tall ? width * 0.72 : width / (X_MAX / Y_MAX))));
    if (width === this.width && height === this.height) return;
    this.width = width; this.height = height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.root.style.height = `${height}px`;
    for (const c of this.layers) { c.width = Math.round(width * dpr); c.height = Math.round(height * dpr); c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0); }
    if (!this.moved) this.#fitWorld();
    this.redraw();
  }

  /** The view that holds the whole graph: the whole projection for a map, the nodes' own extent for a diagram. */
  #fitWorld() {
    const b = this.bounds;
    // A diagram of one node has no extent of its own: it is given the extent of a circle of radius 1.
    const point = b.x1 - b.x0 < 1e-9 && b.y1 - b.y0 < 1e-9;
    const w = point ? 2 : Math.max(b.x1 - b.x0, 1e-6), h = point ? 2 : Math.max(b.y1 - b.y0, 1e-6);
    // Around a circle with names the names need room; a diagram keeps a margin; a map fills the frame.
    const scale = Math.min(this.width / w, this.height / h) * (this.kind === 'geographic' ? 0.97 : this.kind === 'circle' ? (this.named ? 0.42 : 0.9) : 0.66);
    this.view = { scale, tx: this.width / 2 - ((b.x0 + b.x1) / 2) * scale, ty: this.height / 2 + ((b.y0 + b.y1) / 2) * scale };
  }

  /** Ends a glide in flight: the person took the view in hand, and a glide would overwrite what they did. */
  #endGlide() { cancelAnimationFrame(this.glideRaf); }

  /** The whole world again. */
  world() { this.#endGlide(); this.moved = false; this.#fitWorld(); this.redraw(); }

  /** Fits the view to what is lit; the whole world if nothing is. */
  fitLit() {
    const ids = this.model ? [...this.model.firstReached.keys()] : this.elements ? this.elements.nodes : [];
    const view = this.#viewFor(ids);
    if (!view) { this.world(); return; }
    this.#endGlide(); this.view = view; this.moved = true; this.redraw();
  }

  /** The view that holds the given nodes with a margin; null if fewer than two of them are drawn. */
  #viewFor(ids) {
    let n = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const id of ids) { const p = this.pos.get(id); if (!p) continue; n++; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    if (n < 2) return null;
    const scale = Math.min(this.width / Math.max(x1 - x0, 0.02), this.height / Math.max(y1 - y0, 0.02)) * 0.86;
    return { scale, tx: this.width / 2 - ((x0 + x1) / 2) * scale, ty: this.height / 2 + ((y0 + y1) / 2) * scale };
  }

  /** Moves the view to another over a moment, redrawing as it goes; at once with reduced motion. */
  #glide(target, duration = 450) {
    cancelAnimationFrame(this.glideRaf);
    this.moved = true;
    if (reducedMotion()) { this.view = target; this.redraw(); return; }
    const from = this.view, started = performance.now();
    const step = (now) => {
      const k = ease(Math.min(1, (now - started) / duration));
      this.view = { scale: from.scale * (target.scale / from.scale) ** k, tx: from.tx + (target.tx - from.tx) * k, ty: from.ty + (target.ty - from.ty) * k };
      this.redraw();
      if (k < 1) this.glideRaf = requestAnimationFrame(step);
    };
    this.glideRaf = requestAnimationFrame(step);
  }

  /** With "follow" on, the view moves to hold everything reached up to a hop, so that the hop in flight stays in view. */
  #followTo(hop) {
    if (!this.follow || !this.model || this.held) return;   // not while the person holds the map: it would pull it away
    const ids = [];
    for (const [id, first] of this.model.firstReached) if (first <= hop) ids.push(id);
    const view = this.#viewFor(ids);
    if (view) this.#glide(view);
  }

  setFollow(on) { this.follow = Boolean(on); }

  zoom(factor, cx = this.width / 2, cy = this.height / 2) {
    this.#endGlide();
    const v = this.view, scale = Math.max(20, Math.min(40000, v.scale * factor)), k = scale / v.scale;
    this.view = { scale, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k };
    this.moved = true; this.redraw();
  }

  #sx(x) { return x * this.view.scale + this.view.tx; }
  #sy(y) { return this.view.ty - y * this.view.scale; }

  // ---- The graph --------------------------------------------------------------------------------------------

  /**
   * Draws the graph as the store holds it. `graph`: { nodes: Map id → { id, labels, properties }, rels: [{ id, start, end }] }.
   * Returns how many nodes have no position and are therefore not drawn. A relationship that touches such a node
   * is not drawn either; `stats().relationships` says how many are.
   */
  setGraph(graph) {
    this.fill = null;
    this.nodes = graph.nodes; this.pos = new Map(); this.arcs = new Map(); this.connected = new Set();
    // Where the nodes go: on the map by lat and lon, or as a diagram by x and y, whichever more of the nodes have
    // (the map if as many). A node without that pair has no position and is not drawn; the others still are, so
    // that one node a statement created does not take the whole drawing away.
    const all = [...graph.nodes.values()];
    const has = (n, a, b) => typeof n.properties[a] === 'number' && typeof n.properties[b] === 'number';
    const placed = all.filter((n) => has(n, 'lat', 'lon')).length, drawn = all.filter((n) => has(n, 'x', 'y')).length;
    // When no node says where it is, the page places the nodes itself, on circles, in the order Relate returned
    // them. Those positions mean nothing, and the page says so beside the map (main.js).
    const kind = all.length === 0 ? 'none' : placed === 0 && drawn === 0 ? 'circle' : placed >= drawn ? 'geographic' : 'plane';
    for (const node of all) {
      const p = node.properties;
      if (kind === 'geographic' && has(node, 'lat', 'lon')) this.pos.set(node.id, project(p.lon, p.lat));
      else if (kind === 'plane' && has(node, 'x', 'y')) this.pos.set(node.id, [p.x, p.y]);
    }
    if (kind === 'circle') circleLayout(Math.min(all.length, MOST_PLACED)).forEach((place, i) => this.pos.set(all[i].id, place));
    const diagram = kind === 'plane' || kind === 'circle';
    let bounds = { x0: -X_MAX, x1: X_MAX, y0: -Y_MAX, y1: Y_MAX };
    if (diagram) {
      bounds = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
      for (const [x, y] of this.pos.values()) { bounds.x0 = Math.min(bounds.x0, x); bounds.x1 = Math.max(bounds.x1, x); bounds.y0 = Math.min(bounds.y0, y); bounds.y1 = Math.max(bounds.y1, y); }
    }
    // A node with a relationship in the store is drawn as such, also when that relationship has no place to be drawn.
    for (const rel of graph.rels) { this.connected.add(rel.start); this.connected.add(rel.end); }
    const bothPlaced = (rel) => this.pos.has(rel.start) && this.pos.has(rel.end);
    if (kind === 'geographic') {
      for (const rel of graph.rels) {
        if (!bothPlaced(rel)) continue;
        const a = graph.nodes.get(rel.start).properties, b = graph.nodes.get(rel.end).properties;
        this.arcs.set(rel.id, { pieces: projectedArc(a.lon, a.lat, b.lon, b.lat), start: rel.start, end: rel.end });
      }
    } else if (diagram) {
      // Relationships between the same two nodes are drawn as curves side by side, so that each can be seen.
      const middle = [(bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2];
      const extent = Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0) || 2;
      const between = new Map();
      for (const rel of graph.rels.filter(bothPlaced)) { const key = rel.start < rel.end ? `${rel.start}|${rel.end}` : `${rel.end}|${rel.start}`; (between.get(key) ?? between.set(key, []).get(key)).push(rel); }
      for (const rels of between.values()) rels.forEach((rel, k) => {
        const [low, high] = rel.start < rel.end ? [rel.start, rel.end] : [rel.end, rel.start];
        const [ax, ay] = this.pos.get(low), [bx, by] = this.pos.get(high);
        if (low === high) {
          // A relationship from a node to itself: a small loop on the side that faces away from the middle.
          const away = Math.hypot(ax - middle[0], ay - middle[1]), ux = away < 1e-9 ? 0 : (ax - middle[0]) / away, uy = away < 1e-9 ? 1 : (ay - middle[1]) / away;
          const r = extent * 0.035 * (1 + k * 0.6), loop = new Float32Array(34);
          for (let i = 0; i <= 16; i++) { const t = 2 * Math.PI * i / 16, c = Math.cos(t), s = Math.sin(t); loop[i * 2] = ax + ux * r - (ux * c - uy * s) * r; loop[i * 2 + 1] = ay + uy * r - (ux * s + uy * c) * r; }
          this.arcs.set(rel.id, { pieces: [loop], start: rel.start, end: rel.end });
          return;
        }
        const bend = (k - (rels.length - 1) / 2) * 0.28;
        const cx = (ax + bx) / 2 - (by - ay) * bend, cy = (ay + by) / 2 + (bx - ax) * bend;
        const points = new Float32Array(34);
        for (let i = 0; i <= 16; i++) {
          const t = rel.start === low ? i / 16 : 1 - i / 16, u = 1 - t;
          points[i * 2] = u * u * ax + 2 * u * t * cx + t * t * bx; points[i * 2 + 1] = u * u * ay + 2 * u * t * cy + t * t * by;
        }
        this.arcs.set(rel.id, { pieces: [points], start: rel.start, end: rel.end });
      });
    }
    // A graph of a few nodes is drawn large, with names; a graph of thousands as dots and faint lines.
    this.small = this.pos.size <= 150 && this.arcs.size <= 300;
    // Names are written where there is room for them: on a circle, only while one circle holds every node.
    const named = this.small && (kind !== 'circle' || this.pos.size <= PER_RING);
    // The first label is written beside the name when the nodes do not all have the same one.
    this.labelled = new Set(all.map((n) => n.labels?.[0] ?? '')).size > 1;
    if (kind !== this.kind || named !== this.named || JSON.stringify(bounds) !== JSON.stringify(this.bounds)) { this.kind = kind; this.named = named; this.bounds = bounds; this.moved = false; }
    if (kind !== 'none' && this.tall !== diagram) { this.tall = diagram; this.#resize(); }
    if (!this.moved) this.#fitWorld();
    this.grid = null;
    this.redraw();
    return graph.nodes.size - this.pos.size;
  }

  #trace(ctx, pieces) {
    for (const p of pieces) { ctx.moveTo(this.#sx(p[0]), this.#sy(p[1])); for (let i = 2; i < p.length; i += 2) ctx.lineTo(this.#sx(p[i]), this.#sy(p[i + 1])); }
  }

  /** Traces the first fraction `f` of an arc, from its start, or from its end when `backwards`. Returns the head's place. */
  #tracePart(ctx, pieces, f, backwards) {
    let total = 0; for (const p of pieces) total += p.length / 2 - 1;
    let left = f * total, hx = 0, hy = 0;
    for (let k = 0; k < pieces.length && left > 0; k++) {
      const p = pieces[backwards ? pieces.length - 1 - k : k], n = p.length / 2;
      const at = (i) => { const j = backwards ? n - 1 - i : i; return [this.#sx(p[j * 2]), this.#sy(p[j * 2 + 1])]; };
      let [x, y] = at(0); ctx.moveTo(x, y); hx = x; hy = y;
      for (let i = 1; i < n && left > 0; i++) {
        const [nx, ny] = at(i);
        if (left >= 1) { ctx.lineTo(nx, ny); hx = nx; hy = ny; left -= 1; }
        else { hx = x + (nx - x) * left; hy = y + (ny - y) * left; ctx.lineTo(hx, hy); left = 0; }
        x = nx; y = ny;
      }
    }
    return [hx, hy];
  }

  #clear(ctx) { ctx.clearRect(0, 0, this.width, this.height); }

  /**
   * True when each relationship carries an arrowhead: on a small diagram, where the direction a relationship is
   * stored in is data the reader needs and can see. Not on the map of flights, where thousands of lines cross.
   */
  #arrows() { return this.small && (this.kind === 'plane' || this.kind === 'circle'); }

  /**
   * Adds a relationship's arrowhead to the path being built: a triangle that points at the node the relationship
   * is stored as ending at, set back from it so that the node's own mark does not cover it.
   */
  #arrowhead(ctx, arc, size) {
    const p = arc.pieces[arc.pieces.length - 1], n = p.length / 2;
    const ex = this.#sx(p[(n - 1) * 2]), ey = this.#sy(p[(n - 1) * 2 + 1]);
    // The direction the line arrives in: from the last point before the end that is not the end itself.
    let d = 0, bx = ex, by = ey;
    for (let k = n - 2; k >= 0 && d < 1e-6; k--) { bx = this.#sx(p[k * 2]); by = this.#sy(p[k * 2 + 1]); d = Math.hypot(ex - bx, ey - by); }
    if (d < 1e-6) return;
    const ux = (ex - bx) / d, uy = (ey - by) / d, tx = ex - ux * 13, ty = ey - uy * 13;
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - ux * size - uy * size * 0.55, ty - uy * size + ux * size * 0.55);
    ctx.lineTo(tx - ux * size + uy * size * 0.55, ty - uy * size - ux * size * 0.55);
    ctx.closePath();
  }

  #drawBase() {
    const started = performance.now();
    const ctx = this.base, c = CHROME[scheme()];
    ctx.globalAlpha = 1; ctx.fillStyle = c.surface; ctx.fillRect(0, 0, this.width, this.height);
    // The outline of the projection and a graticule every 30 degrees: the only marks that are not data.
    if (this.kind === 'geographic') {
      ctx.strokeStyle = c.grid; ctx.lineWidth = 1; ctx.beginPath();
      for (let lon = -180; lon <= 180; lon += 30) for (let lat = -90; lat <= 90; lat += 5) { const [x, y] = project(lon, lat); if (lat === -90) ctx.moveTo(this.#sx(x), this.#sy(y)); else ctx.lineTo(this.#sx(x), this.#sy(y)); }
      for (let lat = -90; lat <= 90; lat += 30) { const [x0, y] = project(-180, lat), [x1] = project(180, lat); ctx.moveTo(this.#sx(x0), this.#sy(y)); ctx.lineTo(this.#sx(x1), this.#sy(y)); }
      ctx.stroke();
    }
    // Every relationship, faint. Stroked in batches so that where many cross, the place is darker.
    ctx.strokeStyle = c.faint; ctx.lineWidth = this.small ? 1.5 : 0.5; ctx.globalAlpha = this.small ? 0.55 : 0.07;
    let n = 0; ctx.beginPath();
    for (const arc of this.arcs.values()) { this.#trace(ctx, arc.pieces); if (++n % 1500 === 0) { ctx.stroke(); ctx.beginPath(); } }
    ctx.stroke();
    if (this.#arrows()) { ctx.fillStyle = c.faint; ctx.globalAlpha = 0.8; ctx.beginPath(); for (const arc of this.arcs.values()) this.#arrowhead(ctx, arc, 12); ctx.fill(); }
    // Every node: one with a relationship as a dot, one without as a fainter, smaller dot.
    ctx.fillStyle = c.faint;
    for (const [id, [x, y]] of this.pos) {
      const has = this.connected.has(id);
      ctx.globalAlpha = has ? (this.small ? 0.9 : 0.75) : 0.3;
      if (this.small) { ctx.beginPath(); ctx.arc(this.#sx(x), this.#sy(y), 6, 0, Math.PI * 2); ctx.fill(); }
      else { const r = has ? 1.1 : 0.7; ctx.fillRect(this.#sx(x) - r, this.#sy(y) - r, r * 2, r * 2); }
    }
    ctx.globalAlpha = 1;
    this.baseMs = performance.now() - started;
  }

  // ---- What is lit ------------------------------------------------------------------------------------------

  /** Brightness is data: the opacity of a lit relationship follows the number of lit paths that cross it at that hop, on a logarithmic scale. */
  #alpha(paths) { return this.maxPaths <= 1 ? 0.8 : 0.28 + 0.72 * Math.log1p(paths) / Math.log1p(this.maxPaths); }

  /** Strokes the steps of one hop, whole, in three brightness groups. */
  #strokeHop(ctx, hop, multiply = 1) {
    ctx.strokeStyle = hopColor(hop.hop); ctx.lineWidth = this.small ? 4 : 1;
    const groups = [[], [], []];
    for (const step of hop.steps) { const a = this.#alpha(step.paths); groups[a < 0.5 ? 0 : a < 0.75 ? 1 : 2].push(step); }
    [0.4, 0.65, 0.95].forEach((alpha, g) => {
      if (!groups[g].length) return;
      ctx.globalAlpha = alpha * multiply; ctx.beginPath();
      for (const step of groups[g]) { const arc = this.arcs.get(step.rel); if (arc) this.#trace(ctx, arc.pieces); }
      ctx.stroke();
      // The arrowhead of a lit relationship takes the hop's colour. It points the way the relationship is stored,
      // which is not always the way the path walked it.
      if (this.#arrows()) { ctx.fillStyle = hopColor(hop.hop); ctx.beginPath(); for (const step of groups[g]) { const arc = this.arcs.get(step.rel); if (arc) this.#arrowhead(ctx, arc, 16); } ctx.fill(); }
    });
    ctx.globalAlpha = 1;
  }

  /** A lit node. In a small graph every mark is four times the size. */
  #dot(ctx, id, radius, color, alpha = 1) {
    const p = this.pos.get(id); if (!p) return;
    ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(this.#sx(p[0]), this.#sy(p[1]), radius * (this.small ? 4 : 1), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  }

  /** The text cut to a width, with an ellipsis when it was cut. The whole name is in the node's tooltip. */
  #fitted(ctx, text, width) {
    if (ctx.measureText(text).width <= width) return text;
    let cut = text;
    while (cut.length > 1 && ctx.measureText(cut + '…').width > width) cut = cut.slice(0, -1);
    return cut + '…';
  }

  /**
   * In a small graph each node carries its name: the first of its properties name, title, id, key (layout.js),
   * with its first label when the nodes have different ones. On a diagram a name stands outside its node, on the
   * side that faces away from the middle, so that it does not sit on the node's lines; around a circle it is
   * written along the radius. Each is on a strip of the surface colour, so that a line does not cross the letters.
   */
  #drawLabels(ctx) {
    if (!this.named) return;
    const c = CHROME[scheme()], b = this.bounds;
    const diagram = this.kind === 'plane' || this.kind === 'circle';
    const middle = [this.#sx((b.x0 + b.x1) / 2), this.#sy((b.y0 + b.y1) / 2)];
    const write = (text, x, y) => {
      ctx.strokeStyle = c.surface; ctx.lineWidth = 5; ctx.globalAlpha = 0.9; ctx.strokeText(text, x, y);
      ctx.fillStyle = c.ink; ctx.globalAlpha = 1; ctx.fillText(text, x, y);
    };
    ctx.lineJoin = 'round';
    for (const [id, [x, y]] of this.pos) {
      const node = this.nodes.get(id), name = nodeName(node), label = node?.labels?.[0];
      const text = name === null ? (label ? `:${label}` : null) : this.labelled && label ? `${name} :${label}` : name;
      if (text === null) continue;
      const sx = this.#sx(x), sy = this.#sy(y);
      if (this.kind === 'circle') {
        // Along the radius, reading outwards on the right half and inwards on the left, never upside down.
        const angle = Math.atan2(sy - middle[1], sx - middle[0]), left = Math.cos(angle) < -1e-9;
        // The room a name has: from its node to the edge of the frame, along the radius.
        const ux = Math.cos(angle), uy = Math.sin(angle);
        const edge = Math.min(ux > 1e-9 ? (this.width - sx) / ux : ux < -1e-9 ? sx / -ux : Infinity, uy > 1e-9 ? (this.height - sy) / uy : uy < -1e-9 ? sy / -uy : Infinity);
        const room = Math.max(24, edge - 24);
        ctx.font = '600 12px system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = left ? 'right' : 'left';
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(left ? angle + Math.PI : angle);
        write(this.#fitted(ctx, text, room), left ? -16 : 16, 0);
        ctx.restore();
        continue;
      }
      let side = diagram ? labelSide(sx - middle[0], sy - middle[1]) : { x: 0, y: 1, align: 'center', baseline: 'top' };
      ctx.font = '600 13px system-ui, sans-serif';
      // A name the frame would cut goes above or below its node instead, and is then kept inside the frame.
      const wide = ctx.measureText(text).width, edge = 6;
      const from = (s) => sx + s.x * 16 - (s.align === 'right' ? wide : s.align === 'center' ? wide / 2 : 0);
      if (from(side) < edge || from(side) + wide > this.width - edge) side = sy > middle[1] ? { x: 0, y: 1, align: 'center', baseline: 'top' } : { x: 0, y: -1, align: 'center', baseline: 'bottom' };
      const shift = Math.max(0, edge - from(side)) - Math.max(0, from(side) + wide - (this.width - edge));
      ctx.textAlign = side.align; ctx.textBaseline = side.baseline;
      write(text, sx + side.x * 16 + shift, sy + side.y * 16);
    }
  }

  #drawLit() {
    this.#clear(this.lit);
    this.#drawLitMarks();
    this.#drawLabels(this.lit);
  }

  #drawLitMarks() {
    const ctx = this.lit, c = CHROME[scheme()];
    if (this.elements) {                               // nodes and relationships with no hop order: one colour
      ctx.strokeStyle = hopColor(1); ctx.lineWidth = this.small ? 4 : 1.2; ctx.globalAlpha = 0.9; ctx.beginPath();
      for (const id of this.elements.rels) { const arc = this.arcs.get(id); if (arc) this.#trace(ctx, arc.pieces); }
      ctx.stroke();
      if (this.#arrows()) { ctx.fillStyle = hopColor(1); ctx.beginPath(); for (const id of this.elements.rels) { const arc = this.arcs.get(id); if (arc) this.#arrowhead(ctx, arc, 16); } ctx.fill(); }
      ctx.globalAlpha = 1;
      for (const id of this.elements.nodes) this.#dot(ctx, id, this.small ? 2 : 3, hopColor(1));
      return;
    }
    if (!this.model) return;
    // Later hops first, so that an earlier hop is drawn over a later one.
    for (let i = this.shown - 1; i >= 0; i--) this.#strokeHop(ctx, this.model.hops[i]);
    for (const [id, hop] of this.model.firstReached) if (hop >= 1 && hop <= this.shown) this.#dot(ctx, id, 1.8, hopColor(hop));
    // A start node: a ring in the text ink, so that it is not mistaken for a hop.
    ctx.strokeStyle = c.ink; ctx.lineWidth = this.small ? 2 : 1.5;
    for (const id of this.model.starts) { const p = this.pos.get(id); if (!p) continue; ctx.beginPath(); ctx.arc(this.#sx(p[0]), this.#sy(p[1]), this.small ? 11 : 4.5, 0, Math.PI * 2); ctx.stroke(); }
  }

  #drawMotion(now) {
    const ctx = this.motion;
    this.#clear(ctx);
    const hop = this.model?.hops[this.anim.hop];
    if (this.anim.playing && hop) {
      const f = ease(Math.min(1, this.anim.t));
      if (hop.steps.length > FADE_ABOVE) this.#strokeHop(ctx, hop, f);
      else {
        ctx.strokeStyle = hopColor(hop.hop); ctx.lineWidth = this.small ? 4 : 1.2; ctx.globalAlpha = 0.9; ctx.beginPath();
        const heads = [];
        for (const step of hop.steps) { const arc = this.arcs.get(step.rel); if (!arc) continue; const head = this.#tracePart(ctx, arc.pieces, f, step.from !== arc.start); if (hop.steps.length <= 1500) heads.push(head); }
        ctx.stroke(); ctx.globalAlpha = 1;
        ctx.fillStyle = hopColor(hop.hop);
        for (const [x, y] of heads) { ctx.beginPath(); ctx.arc(x, y, this.small ? 5 : 1.8, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    // A node that has just been reached is drawn larger for a moment.
    this.pops = this.pops.filter((p) => now - p.at < 350);
    for (const p of this.pops) { const k = 1 - (now - p.at) / 350; this.#dot(ctx, p.id, 1.8 + 4 * k, hopColor(p.hop), 0.25 + 0.5 * k); }
  }

  redraw() {
    if (!this.width) return;
    this.grid = null;
    this.#drawBase();
    if (this.fill) this.#drawFillRange(0, this.fill.nodesTo, 0, this.fill.routesTo);
    this.#drawLit();
    this.#drawMotion(performance.now());
  }

  // ---- The lighting -----------------------------------------------------------------------------------------

  #tell() {
    const hops = this.model?.hops.length ?? 0;
    this.onState?.({ hop: this.shown, hops, playing: this.anim.playing, done: this.shown >= hops, fading: this.anim.playing && (this.model?.hops[this.anim.hop]?.steps.length ?? 0) > FADE_ABOVE });
  }

  #stop() { this.anim.playing = false; cancelAnimationFrame(this.anim.raf); }

  /** Sets what is lit from a hop model, and plays it from the start (or shows it whole, with reduced motion). */
  setPaths(model) {
    this.#stop();
    this.model = model; this.elements = null; this.pops = []; this.frames = [];
    this.maxPaths = Math.max(1, ...model.hops.flatMap((h) => h.steps.map((s) => s.paths)));
    if (reducedMotion() || !model.hops.length) { this.shown = model.hops.length; this.#drawLit(); this.#drawMotion(performance.now()); this.#tell(); }
    else this.replay();
  }

  /** Lights nodes and relationships together, with no hop order. */
  setElements(elements) { this.#stop(); this.model = null; this.elements = elements; this.shown = 0; this.pops = []; this.#drawLit(); this.#drawMotion(performance.now()); this.#tell(); }

  clearLit() { this.#stop(); this.model = null; this.elements = null; this.shown = 0; this.pops = []; this.#drawLit(); this.#drawMotion(performance.now()); this.#tell(); }

  #duration(hop) { return (700 + 900 * Math.min(1, hop.steps.length / 3000)) / this.anim.speed; }

  #frame = (now) => {
    const a = this.anim;
    if (!a.playing && !this.pops.length) return;
    const dt = now - a.last; a.last = now;
    const hop = a.playing ? this.model.hops[a.hop] : null;
    if (hop) {
      if (dt > 0 && dt < 1000) this.frames.push(dt);
      a.t += dt / this.#duration(hop);
    }
    if (hop && a.t >= 1) {
      // The hop is complete: it joins the lit layer, and the nodes it reached for the first time are marked.
      for (const [id, first] of this.model.firstReached) if (first === hop.hop) this.pops.push({ id, hop: hop.hop, at: now });
      if (this.pops.length > 400) this.pops.length = 400;
      this.shown = a.hop + 1; a.hop++; a.t = 0;
      this.#drawLit();
      this.#followTo(Math.min(this.shown + 1, this.model.hops.length));
      if (a.hop >= this.model.hops.length) a.playing = false;
      this.#tell();
    }
    this.#drawMotion(now);
    if (a.playing || this.pops.length) a.raf = requestAnimationFrame(this.#frame);
  };

  play() {
    if (!this.model?.hops.length || this.anim.playing) return;
    if (this.shown >= this.model.hops.length) { this.replay(); return; }
    cancelAnimationFrame(this.anim.raf);               // a loop may still be fading the last marks: one loop only
    this.anim = { ...this.anim, hop: this.shown, t: 0, playing: true, last: performance.now() };
    this.#tell(); this.anim.raf = requestAnimationFrame(this.#frame);
  }

  /** Stops the hop in flight. The marks of nodes just reached still fade: the loop goes on until they have. */
  pause() {
    this.#stop(); this.#drawMotion(performance.now());
    if (this.pops.length) this.anim.raf = requestAnimationFrame(this.#frame);
    this.#tell();
  }

  replay() {
    if (!this.model?.hops.length) return;
    this.#stop(); this.shown = 0; this.pops = []; this.frames = []; this.#drawLit();
    this.#followTo(1);
    this.anim = { ...this.anim, hop: 0, t: 0, playing: true, last: performance.now() };
    this.#tell(); this.anim.raf = requestAnimationFrame(this.#frame);
  }

  /** Shows hops 1 to `count` complete, with nothing in flight. */
  showUpTo(count) {
    if (!this.model) return;
    this.#stop(); this.shown = Math.max(0, Math.min(this.model.hops.length, count)); this.pops = [];
    this.#drawLit(); this.#drawMotion(performance.now()); this.#tell();
  }

  step(by) { this.showUpTo(this.shown + by); }
  setSpeed(speed) { this.anim.speed = speed; }

  // ---- The store being filled -------------------------------------------------------------------------------

  /**
   * While the store fills, each batch is drawn as Relate confirms it, from the rows that were sent. When the
   * store is ready the whole drawing is replaced by what is read back from the store.
   */
  fillBegin(tables) {
    this.#stop(); this.model = null; this.elements = null; this.shown = 0; this.pos = new Map(); this.arcs = new Map(); this.connected = new Set(); this.nodes = new Map();
    const col = (t, name) => t?.columns.indexOf(name) ?? -1;
    const a = tables.airports, r = tables.routes;
    // Only a data set of places is drawn while it fills; any other appears when the store is ready.
    if (!a || col(a, 'lat') < 0 || col(a, 'lon') < 0 || !r) { this.fill = null; this.kind = 'none'; this.named = false; this.redraw(); return; }
    if (this.tall) { this.tall = false; this.#resize(); }
    if (this.kind !== 'geographic') { this.kind = 'geographic'; this.small = false; this.named = false; this.bounds = { x0: -X_MAX, x1: X_MAX, y0: -Y_MAX, y1: Y_MAX }; this.moved = false; this.#fitWorld(); }
    const [id, lat, lon] = [col(a, 'id'), col(a, 'lat'), col(a, 'lon')];
    this.fill = { airports: a.rows.map((row) => project(row[lon], row[lat])), byId: new Map(a.rows.map((row) => [row[id], [row[lon], row[lat]]])), routes: r.rows, src: col(r, 'src'), dst: col(r, 'dst'), nodesTo: 0, routesTo: 0 };
    this.redraw();
  }

  /** A batch was confirmed: rows up to `to` of the step's table are now in the store. Draws the new rows. */
  fillBatch(step, to) {
    const f = this.fill;
    if (!f || reducedMotion() || typeof to !== 'number') return;
    if (step === 'airports') { this.#drawFillRange(f.nodesTo, to, 0, 0); f.nodesTo = to; }
    else if (step === 'routes') { this.#drawFillRange(0, 0, f.routesTo, to); f.routesTo = to; }
  }

  /** Draws airports [nodeFrom, nodeTo) and routes [routeFrom, routeTo) of the rows being filled, in the base layer's style. */
  #drawFillRange(nodeFrom, nodeTo, routeFrom, routeTo) {
    const f = this.fill; if (!f) return;
    const ctx = this.base, c = CHROME[scheme()];
    if (routeTo > routeFrom) {
      ctx.strokeStyle = c.faint; ctx.lineWidth = 0.5; ctx.globalAlpha = 0.07; ctx.beginPath();
      for (let i = routeFrom; i < routeTo; i++) {
        const a = f.byId.get(f.routes[i][f.src]), b = f.byId.get(f.routes[i][f.dst]);
        if (a && b) this.#trace(ctx, projectedArc(a[0], a[1], b[0], b[1]));
        if ((i - routeFrom) % 1500 === 1499) { ctx.stroke(); ctx.beginPath(); }
      }
      ctx.stroke();
    }
    ctx.fillStyle = c.faint; ctx.globalAlpha = 0.5;
    for (let i = nodeFrom; i < nodeTo; i++) { const [x, y] = f.airports[i]; ctx.fillRect(this.#sx(x) - 0.9, this.#sy(y) - 0.9, 1.8, 1.8); }
    ctx.globalAlpha = 1;
  }

  /** Where a node is on the map, in pixels from the map's top left corner; null if it is not drawn. */
  screenOf(id) { const p = this.pos.get(id); return p ? [this.#sx(p[0]), this.#sy(p[1])] : null; }

  // ---- Pointing ---------------------------------------------------------------------------------------------

  #nearest(px, py) {
    if (!this.grid) {                                   // nodes by 16-pixel cell, rebuilt when the view changes
      this.grid = new Map();
      for (const [id, [x, y]] of this.pos) { const key = `${Math.floor(this.#sx(x) / 16)},${Math.floor(this.#sy(y) / 16)}`; (this.grid.get(key) ?? this.grid.set(key, []).get(key)).push(id); }
    }
    // Among the nodes within 10 pixels: a start of the lit paths first, then a lit node, then any node; the
    // nearest within each. At the scale of the whole map many airports share a few pixels, and the lit one is
    // the one the reader is looking at.
    const first = this.model?.firstReached, lit = this.elements ? new Set(this.elements.nodes) : null;
    const reach = this.small ? 16 * 16 : 100;      // within 10 pixels; 16 where the marks are large
    let best = null, bestRank = 3, bestD = reach;
    const cx = Math.floor(px / 16), cy = Math.floor(py / 16);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) for (const id of this.grid.get(`${gx},${gy}`) ?? []) {
      const [x, y] = this.pos.get(id), d = (this.#sx(x) - px) ** 2 + (this.#sy(y) - py) ** 2;
      if (d >= reach) continue;
      const hop = first?.get(id);
      const rank = hop === 0 ? 0 : (hop !== undefined && hop <= this.shown) || lit?.has(id) ? 1 : 2;
      if (rank < bestRank || (rank === bestRank && d < bestD)) { bestRank = rank; bestD = d; best = id; }
    }
    return best;
  }

  #pointer() {
    const root = this.root;
    let drag = null;
    root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.#endGlide(); this.held = true;
      drag = { x: e.clientX, y: e.clientY, tx: this.view.tx, ty: this.view.ty, moved: false }; root.setPointerCapture(e.pointerId);
    });
    const release = (e) => { drag = null; this.held = false; root.releasePointerCapture?.(e.pointerId); root.classList.remove('dragging'); };
    root.addEventListener('pointercancel', release);
    root.addEventListener('pointerup', (e) => {
      const pressed = drag !== null, dragged = drag?.moved; release(e);
      // A press without a drag on a node chooses it. A press that began elsewhere and ends here chooses nothing.
      if (!pressed || dragged || e.button !== 0 || !this.onPick) return;
      const box = root.getBoundingClientRect(), id = this.#nearest(e.clientX - box.left, e.clientY - box.top);
      if (id !== null) this.onPick(this.nodes.get(id));
    });
    root.addEventListener('pointermove', (e) => {
      const box = root.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true; root.classList.add('dragging'); this.tip.hidden = true;
        this.view = { ...this.view, tx: drag.tx + dx, ty: drag.ty + dy }; this.moved = true;
        cancelAnimationFrame(this.panRaf); this.panRaf = requestAnimationFrame(() => this.redraw());
        return;
      }
      const id = this.#nearest(px, py);
      root.classList.toggle('pointing', id !== null && Boolean(this.onPick));
      if (id === null || !this.describe) { this.tip.hidden = true; return; }
      const lines = this.describe(this.nodes.get(id), this.model?.firstReached.get(id));
      this.tip.replaceChildren(...lines.map((line, i) => { const p = document.createElement(i === 0 ? 'strong' : 'span'); p.textContent = line; return p; }));
      this.tip.hidden = false;
      const w = this.tip.offsetWidth, h = this.tip.offsetHeight;
      this.tip.style.left = `${Math.max(4, Math.min(this.width - w - 4, px + 12))}px`;
      this.tip.style.top = `${Math.max(4, Math.min(this.height - h - 4, py + 12))}px`;
    });
    root.addEventListener('pointerleave', () => { this.tip.hidden = true; });
    // The wheel zooms only with Ctrl or Cmd held, so that the page can still be scrolled over the map.
    root.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const box = root.getBoundingClientRect(); this.zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - box.left, e.clientY - box.top); }, { passive: false });
  }

  /** What the map holds and how it ran, for the browser check. Frame times are of the last play. */
  stats() {
    const sorted = [...this.frames].sort((a, b) => a - b);
    const at = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null);
    return { nodes: this.pos.size, relationships: this.arcs.size, kind: this.kind, arrows: this.#arrows(), named: Boolean(this.named), baseMs: this.baseMs, shown: this.shown, hops: this.model?.hops.length ?? 0, playing: this.anim.playing,
      frames: { count: sorted.length, median: at(0.5), p95: at(0.95), max: sorted.at(-1) ?? null } };
  }
}
