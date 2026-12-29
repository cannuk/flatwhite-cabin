import { AquaCard, history, line, number, span, svg, when, type Point } from './aqua';
import { connected, el, emitError, icon, moreInfo, setAttr, setChildren, setText } from './types';
import css from './pump.css' with { type: 'text' };

export interface PumpConfig {
  name?: string;
  switch: string;
  /** A sentence saying what the pump is doing or waiting for. */
  status?: string;
  /** When it last stopped: an input_datetime or a timestamp sensor. */
  last_stop?: string;
  last_minutes?: string;
  last_gallons?: string;
  rate?: string;
  average_rate?: string;
  spring_rate?: string;
  next?: string;
  automation?: string;
  /** What has to hold before the pump may run: each binary sensor with its label. */
  checks?: { entity: string; name: string }[];
  /** Adds a start / stop button on the pump's room page, for everyone or only for administrators. It needs a second tap. */
  control?: boolean | 'admin';
  unit?: string;
}
const ARMED = 4000, DAY = 86400000, SPRING_DAYS = 4;
/** When the pump ran between `from` and `to`, from its recorded states. */
export function runs(states: { start: number; state: string }[], from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  states.forEach((s, i) => {
    if (s.state !== 'on') return;
    const a = Math.max(from, s.start), b = Math.min(to, states[i + 1]?.start ?? to);
    if (b <= a) return;
    if (out.length && out.at(-1)![1] === a) out.at(-1)![1] = b; else out.push([a, b]);
  });
  return out;
}

export class FlatwhitePumpCard extends AquaCard<PumpConfig> {
  protected css = css;
  private wells: Record<string, { box: HTMLElement; value: HTMLElement; unit: HTMLElement }> = {};
  private checks: { entity: string; row: HTMLElement; mark: HTMLElement; answer: HTMLElement }[] = [];
  private past: { start: number; state: string }[] = [];
  private flow: Point[] = [];
  private curve?: SVGElement;
  private armed = 0;
  private busy = false;

  protected build(card: HTMLElement) {
    const c = this.config, n = this.nodes;
    card.classList.add('pump');
    const head = el('header');
    const titles = el('button');
    titles.type = 'button';
    titles.addEventListener('click', () => moreInfo(this, c.switch));
    const status = el('span', 'status');
    n.dot = el('span', 'dot');
    n.state = el('span');
    status.append(n.dot, n.state);
    titles.append(el('h2', '', c.name || 'Pump'), status);
    const glyph = el('span', 'glyph');
    glyph.append(icon('mdi:water-pump'));
    head.append(titles, glyph);

    const lead = el('div', 'lead');
    n.hero = el('span', 'hero');
    n.heroCaption = el('span', 'caption');
    n.sentence = el('span', 'caption');
    lead.append(n.hero, n.heroCaption, n.sentence);

    this.wells = {};
    const well = (key: string, label: string, ref?: string) => {
      const box = el('div', 'well');
      const line = el('span', 'well-value');
      const value = el('span'), unit = el('span', 'well-unit');
      line.append(value, unit);
      box.append(el('span', 'well-label', label), line);
      box.hidden = !ref;
      this.wells[key] = { box, value, unit };
      return box;
    };
    const wells = el('div', 'wells');
    wells.append(well('minutes', 'Last run', c.last_minutes), well('gallons', 'Pumped', c.last_gallons), well('rate', 'Rate', c.rate));

    const more = el('div', 'more');
    const extra = el('div', 'wells');
    extra.append(well('average', 'Usual rate', c.average_rate), well('spring', 'Spring', c.spring_rate), well('next', 'Next cycle', c.next));
    extra.hidden = !(c.average_rate || c.spring_rate || c.next);
    const list = el('ul', 'checks');
    this.checks = (c.checks ?? []).map(({ entity, name }) => {
      const row = el('li', 'check');
      const mark = icon('mdi:circle-outline');
      const answer = el('span', 'answer');
      row.append(mark, el('span', '', name), answer);
      list.append(row);
      return { entity, row, mark, answer };
    });
    n.button = el('button', 'switch');
    (n.button as HTMLButtonElement).type = 'button';
    n.button.hidden = !c.control;
    n.button.addEventListener('click', () => void this.press());
    n.day = el('div', 'record');
    n.track = el('div', 'track');
    n.track.setAttribute('aria-hidden', 'true');
    n.dayText = el('span', 'caption');
    n.day.append(n.track, n.dayText);
    n.springDays = el('div', 'record');
    const chart = svg('svg', { viewBox: '0 0 300 36', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    this.curve = svg('path', {});
    chart.append(this.curve);
    n.springText = el('span', 'caption');
    n.springDays.append(chart, n.springText);
    more.append(n.day, extra, n.springDays, list, n.button);
    n.more = more;
    card.append(head, lead, wells, more);
  }

  protected async load() {
    const c = this.config, now = Date.now();
    const [past, flow] = await Promise.all([history(this.data!, c.switch, now - DAY), c.spring_rate ? history(this.data!, c.spring_rate, now - SPRING_DAYS * DAY) : []]);
    this.past = past;
    this.flow = flow.flatMap(p => { const value = number(p.state); return value === undefined ? [] : [{ start: p.start, value }]; });
  }

  private records() {
    const n = this.nodes, now = Date.now(), from = now - DAY, unit = this.config.unit ?? 'gal';
    // The live state closes the record, so a run that started since it was loaded shows too.
    const e = this.entity(this.config.switch), changed = when(e?.last_changed), last = this.past.at(-1);
    const states = e && changed !== undefined && last && e.state !== last.state ? [...this.past, { start: Math.max(changed, last.start), state: e.state }] : this.past;
    const list = runs(states, from, now);
    n.day.hidden = !states.length;
    setChildren(n.track, JSON.stringify(list.map(r => r.map(t => Math.round((t - from) / DAY * 1000)))), () => list.map(([a, b]) => {
      const i = el('i');
      i.style.left = `${(a - from) / DAY * 100}%`;
      i.style.width = `${(b - a) / DAY * 100}%`;
      return i;
    }));
    setText(n.dayText, list.length ? `Last 24 hours · ran ${list.length === 1 ? 'once' : `${list.length} times`} · ${span(list.reduce((s, [a, b]) => s + b - a, 0))}` : 'Last 24 hours · did not run');
    const flow = this.flow, live = number(this.value(this.config.spring_rate));
    n.springDays.hidden = flow.length < 2;
    if (n.springDays.hidden) return;
    const points = live === undefined ? flow : [...flow, { start: now, value: live }];
    const values = points.map(p => p.value), min = Math.min(...values), max = Math.max(...values), pad = Math.max(0, .5 - (max - min)) / 2;
    setAttr(this.curve!, 'd', line(points, now - SPRING_DAYS * DAY, now, min - pad, max + pad, 300, 36));
    setText(n.springText, `Spring, ${SPRING_DAYS} days · ${this.format(min, 1)}–${this.format(max, 1)} ${unit}/min`);
  }

  private async press() {
    if (this.busy || !connected(this.data)) return;
    if (Date.now() - this.armed > ARMED) {
      this.armed = Date.now();
      this.update();
      setTimeout(() => this.update(), ARMED + 100);
      return;
    }
    this.armed = 0;
    this.busy = true;
    this.update();
    try { await this.data!.callService('switch', this.entity(this.config.switch)?.state === 'on' ? 'turn_off' : 'turn_on', { entity_id: this.config.switch }); }
    catch { emitError(this, 'The pump did not respond. Please try again.'); }
    finally { this.busy = false; this.update(); }
  }

  private fill(key: string, ref: string | undefined, unit: string, digits: number) {
    const v = number(this.value(ref));
    setText(this.wells[key].value, v === undefined ? '—' : this.format(v, digits));
    setText(this.wells[key].unit, v === undefined ? '' : unit);
  }

  protected update() {
    const c = this.config, n = this.nodes, unit = c.unit ?? 'gal';
    const e = this.entity(c.switch);
    const known = !!e && !['unknown', 'unavailable'].includes(e.state);
    const on = e?.state === 'on';
    this.card!.classList.toggle('running', on);
    const automatic = c.automation ? this.entity(c.automation)?.state : undefined;
    setText(n.state, !known ? 'Not responding' : [on ? 'Running' : 'Off', automatic === 'on' ? 'Automatic' : automatic === 'off' ? 'Automatic control is off' : ''].filter(Boolean).join(' · '));
    n.dot.className = `dot ${!known ? 'bad' : on ? 'water' : automatic === 'off' ? 'amber' : ''}`;

    // input_datetime carries the exact moment in `timestamp`; its state has no time zone.
    const stop = this.entity(c.last_stop);
    const stopped = when(number(stop?.attributes.timestamp) ?? this.value(c.last_stop));
    const since = on ? when(e?.last_changed) : stopped;
    setText(n.hero, since === undefined ? '—' : span(Date.now() - since));
    setText(n.heroCaption, on ? 'running so far' : 'since it last ran');
    setText(n.sentence, this.value(c.status) ?? '');
    n.sentence.hidden = !n.sentence.textContent;

    this.fill('minutes', c.last_minutes, 'min', 0);
    this.fill('gallons', c.last_gallons, unit, 0);
    this.fill('rate', c.rate, `${unit}/min`, 2);
    this.fill('average', c.average_rate, `${unit}/min`, 2);
    this.fill('spring', c.spring_rate, `${unit}/min`, 2);
    const next = when(this.value(c.next));
    setText(this.wells.next.value, next === undefined ? '—' : new Intl.DateTimeFormat(this.locale(), { hour: 'numeric', minute: '2-digit' }).format(next));

    n.more.hidden = !this.expanded;
    this.records();
    for (const k of this.checks) {
      const s = this.value(k.entity);
      k.row.classList.toggle('met', s === 'on');
      setAttr(k.mark, 'icon', s === 'on' ? 'mdi:check-circle' : s === undefined ? 'mdi:help-circle-outline' : 'mdi:circle-outline');
      setText(k.answer, s === 'on' ? 'Yes' : s === undefined ? 'Unknown' : 'No');
    }
    n.button.hidden = !(c.control === true || c.control === 'admin' && this.data?.user?.is_admin);
    const armed = Date.now() - this.armed <= ARMED;
    n.button.classList.toggle('armed', armed);
    setText(n.button, this.busy ? 'One moment…' : armed ? `Tap again to ${on ? 'stop' : 'start'} the pump` : on ? 'Stop the pump' : 'Start the pump');
    (n.button as HTMLButtonElement).disabled = !known || this.busy || !connected(this.data);
  }
}
