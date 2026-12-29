import { AquaCard, ago, line, number, read, statistics, svg, when, type Point } from './aqua';
import { el, moreInfo, setAttr, setStyleProp, setText, type Hass } from './types';
import css from './tank.css' with { type: 'text' };

/** One tank. References are entities, or an entity's attribute written `sensor.x.attribute`. */
export interface TankConfig {
  name: string;
  /** Percent full. */
  level: string;
  /** The last reading that made sense, shown greyed when `level` has none. */
  last_level?: string;
  gallons?: string;
  last_gallons?: string;
  /** When the sensor was last heard from, and when it last gave a good reading. */
  seen?: string;
  last_seen?: string;
  /** A problem sensor: on means the level can't be trusted. */
  problem?: string;
  /** Net gal/min in or out, and what flows in. */
  flow?: string;
  inflow?: string;
  /** The pump at this tank and what it does to the level. A drained tank refills by itself. */
  pump?: string;
  pump_effect?: 'fills' | 'drains';
  low?: number;
  full?: number;
  unit?: string;
}
export type Trend = 'filling' | 'draining' | 'full' | 'steady';
export interface TankReading { live: boolean; percent?: number; gallons?: number; at?: number; heard?: number; trend: Trend; low: boolean; inflow?: number }

/** A net flow is an average: until this long after the pump switched it still holds the time before. */
const SETTLE = 20 * 60000;
export function tankReading(hass: Hass, c: TankConfig): TankReading {
  const problem = read(hass, c.problem) === 'on';
  const now = number(read(hass, c.level));
  const live = now !== undefined && !problem;
  const percent = live ? now : number(read(hass, c.last_level)) ?? now;
  const gallons = live ? number(read(hass, c.gallons)) : number(read(hass, c.last_gallons));
  const low = percent !== undefined && percent <= (c.low ?? 20);
  const pump = c.pump ? hass.states[c.pump] : undefined;
  const on = pump?.state === 'on';
  let trend: Trend = 'steady';
  if (live) {
    const flow = number(read(hass, c.flow));
    const settled = !pump || !!c.flow && (when(hass.states[c.flow]?.last_updated) ?? 0) - (when(pump.last_changed) ?? 0) >= SETTLE;
    if (!on && percent! >= (c.full ?? 98)) trend = 'full';
    else if (flow !== undefined && settled) trend = flow > .2 ? 'filling' : flow < -.2 ? 'draining' : 'steady';
    else if (on) trend = c.pump_effect === 'drains' ? 'draining' : 'filling';
    else if (c.pump_effect === 'drains') trend = 'filling';
  }
  const heard = when(read(hass, c.seen));
  return { live, percent, gallons, at: live ? heard : when(read(hass, c.last_seen)), heard, trend, low, inflow: live ? number(read(hass, c.inflow)) : undefined };
}

/** A full tank's surface stays below the rim, so it still reads as water in a glass. */
const HEADROOM = .9;
const HOURS = 48;
const WAVE = 'M0 12V6C75 0 225 0 300 6S525 12 600 6S825 0 900 6S1125 12 1200 6V12Z';
const LINE = 'M0 6C75 0 225 0 300 6S525 12 600 6S825 0 900 6S1125 12 1200 6';

export class FlatwhiteTankCard extends AquaCard<TankConfig> {
  protected css = css;
  private history: Point[] = [];
  private curve?: SVGElement;

  protected build(card: HTMLElement) {
    card.classList.add('tank');
    const vessel = el('div', 'vessel');
    vessel.setAttribute('aria-hidden', 'true');
    const fluid = el('div', 'fluid');
    const wave = (name: string, meniscus: boolean) => {
      const s = svg('svg', { class: `wave ${name}`, viewBox: '0 0 1200 12', preserveAspectRatio: 'none' });
      s.append(svg('path', { d: WAVE }));
      if (meniscus) s.append(svg('path', { d: LINE, class: 'meniscus' }));
      return s;
    };
    fluid.append(wave('back', false), wave('front', true), el('div', 'depth'));
    const scale = el('div', 'scale');
    for (const p of [25, 50, 75]) {
      const mark = el('span', 'mark', String(p));
      mark.style.bottom = `${p * HEADROOM}%`;
      scale.append(mark);
    }
    vessel.append(fluid, scale);
    this.nodes.fluid = fluid;

    const head = el('header');
    const titles = el('div');
    const status = el('div', 'status');
    this.nodes.dot = el('span', 'dot');
    this.nodes.status = el('span');
    status.append(this.nodes.dot, this.nodes.status);
    titles.append(el('h2', '', this.config.name), status);
    head.append(titles);

    const trend = el('div', 'trend');
    const chart = svg('svg', { viewBox: '0 0 300 44', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    this.curve = svg('path', {});
    chart.append(this.curve);
    this.nodes.range = el('span');
    trend.append(chart, this.nodes.range);
    this.nodes.trend = trend;

    const readout = el('button', 'readout');
    readout.type = 'button';
    readout.addEventListener('click', () => moreInfo(this, this.config.level));
    const hero = el('span', 'hero');
    this.nodes.percent = el('span');
    this.nodes.unit = el('span', 'unit', '%');
    hero.append(this.nodes.percent, this.nodes.unit);
    this.nodes.detail = el('span', 'detail');
    this.nodes.seen = el('span', 'seen');
    readout.append(hero, this.nodes.detail, this.nodes.seen);
    this.nodes.readout = readout;
    card.append(vessel, head, readout, trend);
  }

  protected async load() {
    const id = this.config.last_level ?? this.config.level;
    this.history = (await statistics(this.data!, [id], Date.now() - HOURS * 3600000, 'hour', 'mean'))[id];
  }

  protected update() {
    const n = this.nodes, c = this.config, unit = c.unit ?? 'gal';
    const r = tankReading(this.data!, c);
    const known = r.percent !== undefined;
    const cls = this.card!.classList;
    cls.toggle('empty', !known);
    cls.toggle('stale', !r.live);
    cls.toggle('low', r.live && r.low);
    cls.toggle('moving', r.trend === 'filling' || r.trend === 'draining');
    setStyleProp(n.fluid, '--fill', String(Math.round(Math.min(100, Math.max(0, r.percent ?? 0)) * HEADROOM * 10) / 10));
    const trend = { filling: 'Filling', draining: 'Draining', full: 'Full', steady: r.low ? '' : 'Steady' }[r.trend];
    setText(n.status, r.live ? [r.low ? 'Low' : '', trend].filter(Boolean).join(' · ') : 'Not reading');
    n.dot.className = `dot ${!r.live ? '' : r.low ? 'amber' : r.trend === 'full' ? 'good' : r.trend === 'steady' ? '' : 'water'}`;
    setText(n.percent, known ? `${r.live ? '' : '≈ '}${Math.round(r.percent!)}` : '—');
    n.unit.hidden = !known;
    setText(n.detail, [r.gallons !== undefined ? `${this.format(r.gallons)} ${unit}` : '', r.inflow !== undefined ? `+${this.format(r.inflow, 1)} ${unit}/min` : ''].filter(Boolean).join(' · '));
    n.detail.hidden = !n.detail.textContent;
    setText(n.seen, r.live ? (r.at ? `Updated ${ago(Date.now() - r.at)}` : '')
      : r.at && known ? `Last reading ${ago(Date.now() - r.at)}`
      : r.heard ? `No level · sensor heard ${ago(Date.now() - r.heard)}` : 'No reading yet');
    setAttr(n.readout, 'aria-label', known ? `${c.name}: ${Math.round(r.percent!)}% full` : `${c.name}: no reading`);
    const points = this.history;
    n.trend.hidden = !this.expanded || points.length < 2;
    if (!n.trend.hidden) {
      const values = points.map(p => p.value), min = Math.min(...values), max = Math.max(...values);
      /* At least ten points tall, so a tank that barely moved doesn't look like a storm. */
      const pad = Math.max(0, 10 - (max - min)) / 2;
      setAttr(this.curve!, 'd', line(points, points[0].start, points.at(-1)!.start, min - pad, max + pad, 300, 44));
      setText(n.range, `${HOURS} hours · ${Math.round(min)}–${Math.round(max)}%`);
    }
  }
}
