import { AquaCard, line, number, statistics, svg, type Point } from './aqua';
import { el, moreInfo, setAttr, setText } from './types';
import css from './trend.css' with { type: 'text' };

export interface TrendConfig { name?: string; hours?: number; /** Up to two sensors with the same unit. */ series: { entity: string; name: string }[] }

export class FlatwhiteTrendCard extends AquaCard<TrendConfig> {
  protected css = css;
  private points: Point[][] = [];
  private rows: { value: HTMLElement; path: SVGElement }[] = [];
  private at?: number;
  private get hours() { return Math.max(2, this.config.hours ?? 24); }
  setConfig(config: TrendConfig) {
    if (!Array.isArray(config.series) || !config.series.length || config.series.length > 2) throw new Error('trend.series needs one or two sensors');
    super.setConfig(config);
  }
  protected build(card: HTMLElement) {
    const n = this.nodes;
    card.classList.add('trends');
    const head = el('header'), titles = el('div');
    n.when = el('div', 'status');
    titles.append(el('h2', '', this.config.name || 'Temperature'), n.when);
    head.append(titles);
    const series = el('div', 'series'), chart = el('div', 'chart');
    const plot = svg('svg', { viewBox: '0 0 300 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    n.high = el('div', 'rule'); n.low = el('div', 'rule');
    n.highText = el('span'); n.lowText = el('span');
    n.high.append(n.highText); n.low.append(n.lowText);
    n.high.style.top = '0'; n.low.style.bottom = '0';
    n.cursor = el('div', 'cursor');
    n.cursor.hidden = true;
    this.rows = this.config.series.map((s, i) => {
      const box = el('button', 'well');
      box.type = 'button';
      box.addEventListener('click', () => moreInfo(this, s.entity));
      const label = el('span', 'well-label');
      label.append(el('i', `key ${i ? 'used' : 'pumped'}`), el('span', '', s.name));
      const value = el('span', 'well-value');
      box.append(label, value);
      series.append(box);
      const path = svg('path', { class: `s${i}` });
      plot.append(path);
      return { value, path };
    });
    chart.append(n.high, n.low, plot, n.cursor);
    chart.addEventListener('pointermove', e => {
      const r = chart.getBoundingClientRect();
      this.at = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      this.update();
    });
    const leave = () => { this.at = undefined; this.update(); };
    chart.addEventListener('pointerleave', leave);
    chart.addEventListener('pointercancel', leave);
    const axis = el('div', 'axis');
    axis.append(el('span', '', `${this.hours}h ago`), el('span', '', 'Now'));
    card.append(head, series, chart, axis);
  }
  protected async load() {
    const ids = this.config.series.map(s => s.entity);
    const res = await statistics(this.data!, ids, Date.now() - (this.hours + 2) * 3600000, 'hour', 'mean');
    this.points = ids.map(id => res[id]);
  }
  protected update() {
    const n = this.nodes, now = Date.now(), from = now - this.hours * 3600000;
    const degrees = (v?: number) => v === undefined ? '—' : `${Math.round(v)}°`;
    const lines = this.config.series.map((s, i) => {
      const live = number(this.value(s.entity));
      // Hourly means belong to the middle of their hour; the live reading closes the line.
      return [...(this.points[i] ?? []).map(p => ({ start: p.start + 1800000, value: p.value })).filter(p => p.start > from - 3600000 && p.start < now).map(p => ({ ...p, start: Math.max(from, p.start) })), ...(live === undefined ? [] : [{ start: now, value: live }])];
    });
    const values = lines.flat().map(p => p.value);
    const low = Math.floor(Math.min(...values) / 5) * 5, high = Math.max(low + 5, Math.ceil(Math.max(...values) / 5) * 5);
    const t = this.at === undefined ? undefined : from + this.at * (now - from);
    lines.forEach((points, i) => {
      setAttr(this.rows[i].path, 'd', points.length > 1 ? line(points, from, now, low, high, 300, 100) : '');
      const near = t === undefined ? points.at(-1) : points.reduce<Point | undefined>((a, p) => !a || Math.abs(p.start - t) < Math.abs(a.start - t) ? p : a, undefined);
      setText(this.rows[i].value, t === undefined ? degrees(number(this.value(this.config.series[i].entity))) : degrees(near?.value));
    });
    setText(n.highText, values.length ? `${high}°` : ''); setText(n.lowText, values.length ? `${low}°` : '');
    setText(n.when, t === undefined ? 'Now' : new Intl.DateTimeFormat(this.locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(t));
    n.cursor.hidden = this.at === undefined;
    if (this.at !== undefined) n.cursor.style.left = `${this.at * 100}%`;
  }
}
