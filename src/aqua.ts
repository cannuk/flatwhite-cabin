import { setLocale, uiLocale } from './i18n';
import { el, type Entity, type Hass } from './types';
import glass from './glass.css' with { type: 'text' };
import base from './aqua.css' with { type: 'text' };

/** Shared ground for the water cards (tank, pump, water use, rain, temperature trend): lifecycle, readings and statistics. */
export const number = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};
/** A state (`sensor.x`) or one of its attributes (`sensor.x.last_seen`). */
export function read(hass: Hass | undefined, ref?: string): any {
  if (!hass || !ref) return undefined;
  const [domain, object, ...attribute] = ref.split('.');
  const e = hass.states[`${domain}.${object}`];
  const value = attribute.length ? e?.attributes[attribute.join('.')] : e?.state;
  return value === 'unknown' || value === 'unavailable' ? undefined : value;
}
export function when(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const t = typeof value === 'number' ? (value < 1e11 ? value * 1000 : value) : new Date(String(value).replace(/^(\d{4}-\d\d-\d\d) /, '$1T')).getTime();
  return Number.isFinite(t) ? t : undefined;
}
export function span(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return m < 600 && m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)} days`;
}
export const ago = (ms: number) => ms < 60000 ? 'just now' : `${span(ms)} ago`;

export interface Point { start: number; value: number }
/** Long-term statistics as plain points, oldest first. */
export async function statistics(hass: Hass, ids: string[], from: number, period: 'hour' | 'day', type: 'mean' | 'change'): Promise<Record<string, Point[]>> {
  const res = await hass.callWS!({ type: 'recorder/statistics_during_period', start_time: new Date(from).toISOString(), end_time: new Date().toISOString(), statistic_ids: ids, period, types: [type] }) ?? {};
  return Object.fromEntries(ids.map(id => [id, (res[id] ?? []).flatMap((p: any) => {
    const value = number(p[type]), start = when(p.start);
    return value === undefined || start === undefined ? [] : [{ start, value }];
  })]));
}

/** Recorded states since `from`, oldest first; the first one is what it was at `from`. */
export async function history(hass: Hass, id: string, from: number): Promise<{ start: number; state: string }[]> {
  const res = await hass.callWS!({ type: 'history/history_during_period', start_time: new Date(from).toISOString(), end_time: new Date().toISOString(), entity_ids: [id], minimal_response: true, no_attributes: true, significant_changes_only: false }) ?? {};
  return (res[id] ?? []).flatMap((e: any) => { const at = when(e.lc ?? e.lu); return at === undefined ? [] : [{ start: Math.max(from, at), state: String(e.s) }]; });
}

/** A smooth-enough line through `points`, scaled into a w × h box. */
export function line(points: Point[], from: number, to: number, low: number, high: number, w: number, h: number): string {
  const x = (t: number) => ((t - from) / (to - from || 1)) * w;
  const y = (v: number) => h - ((v - low) / (high - low || 1)) * h;
  return points.map((p, i) => `${i ? 'L' : 'M'}${x(p.start).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
}
export function svg(tag: string, attributes: Record<string, string>): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v);
  return e;
}

const REFRESH = 30 * 60000, RETRY = 2 * 60000;
export abstract class AquaCard<C extends object> extends HTMLElement {
  protected root = this.attachShadow({ mode: 'open' });
  protected config = {} as C;
  protected data?: Hass;
  protected card?: HTMLElement;
  protected nodes: Record<string, HTMLElement> = {};
  private tick?: ReturnType<typeof setInterval>;
  private asked = 0;
  private fetching = false;

  static get observedAttributes() { return ['appearance', 'expanded']; }
  attributeChangedCallback() { this.appearance(); if (this.card) this.render(); }
  /** On its room's page a card has space for more than on the overview. */
  protected get expanded() { return this.hasAttribute('expanded'); }

  setConfig(config: C) { this.config = { ...config }; this.card = undefined; this.asked = 0; this.start(); }
  set hass(value: Hass) { setLocale(value.locale?.language); this.data = value; this.render(); }
  get hass() { return this.data as Hass; }
  connectedCallback() { this.start(); this.tick = setInterval(() => this.render(), 30000); }
  disconnectedCallback() { if (this.tick) clearInterval(this.tick); this.tick = undefined; }
  getCardSize() { return 4; }
  getGridOptions() { return { columns: 6, rows: 4, min_columns: 4, min_rows: 3 }; }

  protected abstract css: string;
  protected abstract build(card: HTMLElement): void;
  protected abstract update(): void;
  /** Loads whatever isn't in the live states. Called on first show, then every half hour. */
  protected load?(): Promise<void>;

  private start() {
    if (!this.card) {
      const style = el('style');
      style.textContent = base + this.css + glass;
      this.card = el('article', 'aqua light');
      this.nodes = {};
      this.build(this.card);
      this.root.replaceChildren(style, this.card);
      this.appearance();
    }
    this.render();
  }
  private appearance() {
    const dark = this.getAttribute('appearance') === 'dark';
    this.card?.classList.toggle('dark', dark);
    this.card?.classList.toggle('light', !dark);
  }
  private render() {
    if (!this.card || !this.data) return;
    this.update();
    if (!this.load || !this.isConnected || !this.data.callWS || this.fetching || Date.now() - this.asked < REFRESH) return;
    this.fetching = true;
    this.asked = Date.now();
    this.load().then(() => { if (this.card) this.update(); }, () => { this.asked = Date.now() - REFRESH + RETRY; }).finally(() => { this.fetching = false; });
  }
  protected value(ref?: string) { return read(this.data, ref); }
  protected entity(id?: string): Entity | undefined { return id ? this.data?.states[id] : undefined; }
  protected locale() { return uiLocale(this.data?.locale?.language); }
  protected format(n: number, digits = 0) { return new Intl.NumberFormat(this.locale(), { maximumFractionDigits: digits }).format(n); }
}
