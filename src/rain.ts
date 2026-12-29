import { AquaCard, number, when } from './aqua';
import { el, icon, moreInfo, setChildren, setText, type Hass } from './types';
import css from './rain.css' with { type: 'text' };

export interface RainConfig {
  /** Its state says it in words; `minutes` holds [[time, amount per hour], …] and `updated` when that was fetched. */
  entity: string;
  /** Shown only while this is on. Without it, whenever some minute ahead is wet. */
  show?: string;
  unit?: string;
}
const STALE = 2 * 3600000;
/** The minutes still ahead, or nothing when it stays dry or the forecast is old. */
export function rainAhead(hass: Hass | undefined, c: RainConfig, now = Date.now()): [number, number][] {
  const e = hass?.states[c.entity];
  const updated = when(e?.attributes.updated);
  if (!e || updated !== undefined && now - updated > STALE) return [];
  if (c.show && hass!.states[c.show]?.state !== 'on') return [];
  const minutes = (Array.isArray(e.attributes.minutes) ? e.attributes.minutes : []).filter((m: any) => Array.isArray(m) && number(m[0]) !== undefined && m[0] > now - 60000).map((m: any) => [Number(m[0]), Math.max(0, number(m[1]) ?? 0)] as [number, number]);
  return c.show || minutes.some((m: [number, number]) => m[1] > 0) ? minutes : [];
}

export class FlatwhiteRainCard extends AquaCard<RainConfig> {
  protected css = css;
  protected build(card: HTMLElement) {
    const n = this.nodes;
    card.classList.add('rain');
    const words = el('button', 'words');
    words.type = 'button';
    words.addEventListener('click', () => moreInfo(this, this.config.entity));
    const glyph = el('span', 'glyph');
    glyph.append(icon('mdi:weather-pouring'));
    const text = el('span');
    n.title = el('h2');
    n.peak = el('span', 'caption');
    text.append(n.title, n.peak);
    words.append(glyph, text);
    const shape = el('div', 'shape');
    shape.setAttribute('aria-hidden', 'true');
    n.minutes = el('div', 'minutes');
    const times = el('div', 'times');
    n.end = el('span');
    times.append(el('span', '', 'Now'), n.end);
    shape.append(n.minutes, times);
    card.append(words, shape);
  }
  protected update() {
    const n = this.nodes, ahead = rainAhead(this.data, this.config);
    /* `always`: while customising, so the card can be moved or left out on a dry day. */
    this.hidden = !ahead.length && !this.hasAttribute('always');
    if (this.hidden) return;
    const peak = Math.max(0, ...ahead.map(m => m[1]));
    setText(n.title, ahead.length ? String(this.value(this.config.entity) ?? 'Rain ahead').replace(/\.$/, '') : 'Rain in the next hour');
    setText(n.peak, peak > 0 ? `Up to ${this.format(peak, peak < .1 ? 3 : 2)} ${this.config.unit ?? 'in'}/h` : 'Shown when rain is close');
    setText(n.end, ahead.length ? `${Math.round((ahead.at(-1)![0] - Date.now()) / 60000)} min` : '60 min');
    // Square root: drizzle stays visible beside a downpour. A light shower never fills the height.
    const top = Math.sqrt(Math.max(.1, peak));
    setChildren(n.minutes, JSON.stringify(ahead), () => ahead.map(([, v]) => { const b = el('i'); b.style.setProperty('--h', (Math.sqrt(v) / top * 100).toFixed(1)); return b; }));
  }
}
