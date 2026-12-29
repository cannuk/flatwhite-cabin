import { AquaCard, number, statistics } from './aqua';
import { el, setAttr, setStyleProp, setText } from './types';
import css from './water.css' with { type: 'text' };

export interface WaterConfig {
  name?: string;
  /** Meters that start again every day, kept in long-term statistics. */
  used?: string;
  pumped?: string;
  used_month?: string;
  pumped_month?: string;
  days?: number;
  unit?: string;
}
const KINDS = ['pumped', 'used'] as const;
type Kind = typeof KINDS[number];
const LABEL: Record<Kind, string> = { pumped: 'Pumped', used: 'Used' };
/** The next 1, 2 or 5 × 10ⁿ at or above `max`: a round top for the plot. */
export function niceTop(max: number): number {
  if (!(max > 0)) return 10;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].map(m => m * p).find(v => v >= max)!;
}
const dayStart = (offset: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d.getTime(); };
const dayKey = (t: number) => new Date(t).toDateString();

export class FlatwhiteWaterCard extends AquaCard<WaterConfig> {
  protected css = css;
  private past: Record<Kind, Map<string, number>> = { pumped: new Map(), used: new Map() };
  private columns: { box: HTMLButtonElement; tag: HTMLElement; bars: Record<Kind, HTMLElement> }[] = [];
  private figures = {} as Record<Kind, HTMLElement>;
  /** Days back from today; the readout goes back to today when the pointer leaves. */
  private picked = 0;

  protected build(card: HTMLElement) {
    card.classList.add('water');
    const c = this.config, n = this.nodes;
    const head = el('header');
    const titles = el('div');
    n.day = el('div', 'day');
    titles.append(el('h2', '', c.name || 'Water use'), n.day);
    const figures = el('div', 'head-figures');
    for (const k of KINDS) {
      if (!c[k]) continue;
      const f = el('div', 'figure');
      const label = el('span', 'well-label');
      label.append(el('i', `key ${k}`), el('span', '', LABEL[k]));
      const value = el('span', 'well-value');
      this.figures[k] = el('span');
      value.append(this.figures[k], el('span', 'well-unit', c.unit ?? 'gal'));
      f.append(label, value);
      figures.append(f);
    }
    head.append(titles, figures);

    const days = Math.min(31, Math.max(2, Math.round(c.days ?? 14)));
    const plot = el('div', 'plot');
    plot.style.setProperty('--days', String(days));
    this.columns = Array.from({ length: days }, (_, i) => {
      const back = days - 1 - i;
      const box = el('button', 'column');
      box.type = 'button';
      const bars = el('span', 'bars');
      const made = {} as Record<Kind, HTMLElement>;
      for (const k of KINDS) { made[k] = el('span', `bar ${k}`); if (c[k]) bars.append(made[k]); }
      const tag = el('span', 'tag');
      box.append(bars, tag);
      const pick = () => { this.picked = back; this.update(); };
      box.addEventListener('pointerenter', pick);
      box.addEventListener('focus', pick);
      box.addEventListener('click', pick);
      plot.append(box);
      return { box, tag, bars: made };
    });
    plot.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { this.picked = 0; this.update(); } });
    n.top = el('div', 'grid'); n.half = el('div', 'grid');
    const base = el('div', 'grid base');
    n.topLabel = el('span'); n.halfLabel = el('span');
    n.top.append(n.topLabel); n.half.append(n.halfLabel);
    n.top.style.top = '0';
    n.half.style.top = 'calc((100% - 22px) / 2)';
    base.style.bottom = '22px';
    plot.append(n.top, n.half, base);
    n.month = el('div', 'month');
    card.append(head, plot, n.month);
  }

  protected async load() {
    const ids = KINDS.flatMap(k => this.config[k] ? [this.config[k]!] : []);
    const res = await statistics(this.data!, ids, dayStart(1 - this.columns.length), 'day', 'change');
    for (const k of KINDS) this.past[k] = new Map((res[this.config[k]!] ?? []).map(p => [dayKey(p.start), Math.max(0, p.value)]));
  }

  private amount(kind: Kind, back: number): number | undefined {
    // Today's statistics lag by up to an hour: the meter itself is current.
    return back === 0 ? number(this.value(this.config[kind])) : this.past[kind].get(dayKey(dayStart(-back)));
  }

  protected update() {
    const c = this.config, n = this.nodes, unit = c.unit ?? 'gal', last = this.columns.length - 1;
    const all = this.columns.flatMap((_, i) => KINDS.map(k => this.amount(k, last - i) ?? 0));
    const top = niceTop(Math.max(...all));
    setText(n.topLabel, this.format(top)); setText(n.halfLabel, this.format(top / 2, 1));
    const long = new Intl.DateTimeFormat(this.locale(), { weekday: 'long', month: 'short', day: 'numeric' });
    const name = (back: number) => back === 0 ? 'Today' : back === 1 ? 'Yesterday' : long.format(dayStart(-back));
    const words = (k: Kind, back: number) => { const v = this.amount(k, back); return v === undefined ? '—' : this.format(v); };
    this.columns.forEach((col, i) => {
      const back = last - i;
      for (const k of KINDS) setStyleProp(col.bars[k], '--h', ((this.amount(k, back) ?? 0) / top * 100).toFixed(1));
      setText(col.tag, String(new Date(dayStart(-back)).getDate()));
      col.box.classList.toggle('picked', back === this.picked);
      setAttr(col.box, 'aria-label', [name(back), ...KINDS.filter(k => c[k]).map(k => `${LABEL[k]} ${words(k, back)} ${unit}`)].join(' · '));
    });
    setText(n.day, name(this.picked));
    for (const k of KINDS) if (this.figures[k]) setText(this.figures[k], words(k, this.picked));
    const used = number(this.value(c.used_month)), pumped = number(this.value(c.pumped_month));
    setText(n.month, [used === undefined && pumped === undefined ? '' : 'This month', pumped === undefined ? '' : `${this.format(pumped)} ${unit} pumped`, used === undefined ? '' : `${this.format(used)} ${unit} used`].filter(Boolean).join(' · '));
  }
}
