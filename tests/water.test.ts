import { afterAll, afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { Hass } from '../src/types';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
const { tankReading } = await import('../src/tank');
const { runs } = await import('../src/pump');
const { niceTop } = await import('../src/water');
const { rainAhead } = await import('../src/rain');
const { read, span, when } = await import('../src/aqua');
const { setLocale } = await import('../src/i18n');
// Defined here, not through ../src/index: another test file may have loaded that into its own DOM already.
const cards = { tank: (await import('../src/tank')).FlatwhiteTankCard, pump: (await import('../src/pump')).FlatwhitePumpCard, water: (await import('../src/water')).FlatwhiteWaterCard, rain: (await import('../src/rain')).FlatwhiteRainCard, trend: (await import('../src/trend')).FlatwhiteTrendCard, home: (await import('../src/home')).FlatwhiteHomeCard };
for (const [name, card] of Object.entries(cards)) if (!customElements.get(`flatwhite-${name}-card`)) customElements.define(`flatwhite-${name}-card`, card);

const NOW = new Date(2026, 11, 29, 12, 0).getTime(), MIN = 60000;
beforeEach(() => { setLocale('en-US'); setSystemTime(new Date(NOW)); localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); setSystemTime(); });
const iso = (back: number) => new Date(NOW - back).toISOString();
type S = Record<string, [string | number, Record<string, any>?, number?]>;
function hass(s: S, extra: Partial<Hass> = {}): Hass {
  return { states: Object.fromEntries(Object.entries(s).map(([id, [state, attributes = {}, back = 5 * MIN]]) => [id, { entity_id: id, state: String(state), attributes, last_changed: iso(back), last_updated: iso(back) }])), user: { name: 'Sam' }, locale: { language: 'en-US' }, connection: { connected: true }, callWS: async () => ({}), callService: async () => ({}), ...extra } as unknown as Hass;
}
const main = { name: 'Main', level: 'sensor.level', last_level: 'sensor.last', gallons: 'sensor.gal', last_gallons: 'sensor.last_gal', seen: 'sensor.probe.last_seen', last_seen: 'sensor.good_at', problem: 'binary_sensor.fault', pump: 'switch.pump', pump_effect: 'fills' as const };
const spring = { name: 'Spring', level: 'sensor.level', flow: 'sensor.flow', pump: 'switch.pump', pump_effect: 'drains' as const };

describe('readings', () => {
  test('reads a state or an attribute, and nothing when it is unknown', () => {
    const h = hass({ 'sensor.a': ['7', { last_seen: 'x' }], 'sensor.b': ['unknown'] });
    expect(read(h, 'sensor.a')).toBe('7');
    expect(read(h, 'sensor.a.last_seen')).toBe('x');
    expect(read(h, 'sensor.b')).toBeUndefined();
    expect(read(h, 'sensor.none')).toBeUndefined();
  });
  test('takes seconds, milliseconds and written times', () => {
    expect(when(NOW / 1000)).toBe(NOW);
    expect(when(NOW)).toBe(NOW);
    expect(when(iso(0))).toBe(NOW);
    expect(when('soon')).toBeUndefined();
  });
  test('writes spans briefly', () => expect([0, 59 * MIN, 77 * MIN, 120 * MIN, 30 * 60 * MIN, 72 * 60 * MIN].map(span)).toEqual(['0 min', '59 min', '1h 17m', '2h', '30h', '3 days']));
});

describe('tank', () => {
  test('a live level', () => {
    const r = tankReading(hass({ 'sensor.level': [62.4], 'sensor.gal': [1400], 'switch.pump': ['off'] }), main);
    expect(r).toMatchObject({ live: true, percent: 62.4, gallons: 1400, trend: 'steady', low: false });
  });
  test('falls back to the last good reading, marked as not live', () => {
    const r = tankReading(hass({ 'sensor.level': ['unavailable'], 'sensor.last': [71], 'sensor.last_gal': [1622], 'sensor.good_at': [iso(9 * 60 * MIN)] }), main);
    expect(r).toMatchObject({ live: false, percent: 71, gallons: 1622, at: NOW - 9 * 60 * MIN });
  });
  test('a sensor reporting a problem is not trusted even with a number', () => {
    expect(tankReading(hass({ 'sensor.level': [50], 'binary_sensor.fault': ['on'] }), main).live).toBe(false);
  });
  test('without any reading there is no percentage, never 0', () => {
    expect(tankReading(hass({ 'sensor.level': ['unknown'] }), spring).percent).toBeUndefined();
  });
  test('the pump fills one tank and drains the other, which refills by itself', () => {
    const on = hass({ 'sensor.level': [60], 'switch.pump': ['on'] }), off = hass({ 'sensor.level': [60], 'switch.pump': ['off'] });
    expect([tankReading(on, main).trend, tankReading(on, spring).trend, tankReading(off, spring).trend]).toEqual(['filling', 'draining', 'filling']);
  });
  test('a measured flow counts only once it no longer averages in the time before the pump switched', () => {
    const at = (switched: number) => tankReading(hass({ 'sensor.level': [60], 'sensor.flow': [-2, {}, 0], 'switch.pump': ['off', {}, switched] }), spring).trend;
    expect(at(10 * MIN)).toBe('filling');
    expect(at(30 * MIN)).toBe('draining');
  });
  test('full and low', () => {
    expect(tankReading(hass({ 'sensor.level': [99.3], 'switch.pump': ['off'] }), main).trend).toBe('full');
    expect(tankReading(hass({ 'sensor.level': [20] }), main).low).toBe(true);
    expect(tankReading(hass({ 'sensor.level': [34] }), { ...main, low: 35 }).low).toBe(true);
  });
});

test('pump runs come from its recorded states, cut to the window', () => {
  const at = (start: number, state: string) => ({ start, state });
  expect(runs([at(0, 'on'), at(5, 'off'), at(8, 'on'), at(9, 'unavailable'), at(10, 'on')], 2, 12)).toEqual([[2, 5], [8, 9], [10, 12]]);
  expect(runs([at(3, 'on'), at(4, 'on'), at(6, 'off')], 0, 10)).toEqual([[3, 6]]);
  expect(runs([], 0, 10)).toEqual([]);
});

test('the plot has a round top', () => expect([0, 9, 132, 238, 251, 1001].map(niceTop)).toEqual([10, 10, 150, 250, 300, 1500]));

describe('rain', () => {
  const minutes = [[NOW - 5 * MIN, .2], [NOW, .1], [NOW + MIN, 0]];
  const c = { entity: 'sensor.rain', show: 'binary_sensor.soon' };
  test('only the minutes ahead, only while rain is close', () => {
    expect(rainAhead(hass({ 'sensor.rain': ['Rain', { minutes, updated: NOW }], 'binary_sensor.soon': ['on'] }), c)).toEqual([[NOW, .1], [NOW + MIN, 0]]);
    expect(rainAhead(hass({ 'sensor.rain': ['Rain', { minutes, updated: NOW }], 'binary_sensor.soon': ['off'] }), c)).toEqual([]);
  });
  test('an old forecast is not shown', () => expect(rainAhead(hass({ 'sensor.rain': ['Rain', { minutes, updated: NOW - 3 * 60 * MIN }], 'binary_sensor.soon': ['on'] }), c)).toEqual([]));
});

describe('on the dashboard', () => {
  const config = { discover: false, rooms: [{ id: 'water', name: 'Water', icon: 'mdi:water' }], tanks: [main], pump: { switch: 'switch.pump', control: true }, water: { used: 'sensor.used' }, rain: { entity: 'sensor.rain' }, trend: { series: [{ entity: 'sensor.t', name: 'Pool' }] } };
  function show(h: Hass) { const card = document.createElement('flatwhite-home-card') as any; card.setConfig(config); document.body.append(card); card.hass = h; return card.shadowRoot as ShadowRoot; }
  const inside = (root: ShadowRoot, tag: string) => root.querySelector(tag)?.shadowRoot as ShadowRoot;
  test('shows every water card, hides the rain card when it is dry, and opens the room from a tank', () => {
    const root = show(hass({ 'sensor.level': [15], 'switch.pump': ['on'], 'sensor.used': [55], 'sensor.t': [48] }));
    for (const t of ['tank', 'pump', 'water', 'trend']) expect(root.querySelector(`flatwhite-${t}-card`)).not.toBeNull();
    expect((root.querySelector('flatwhite-rain-card') as HTMLElement).hidden).toBe(true);
    expect([...root.querySelectorAll('.activity-title')].map(e => e.textContent)).toEqual(['Pump running', 'Main at 15%']);
    expect((inside(root, 'flatwhite-pump-card').querySelector('.more') as HTMLElement).hidden).toBe(true);
    (inside(root, 'flatwhite-tank-card').querySelector('.readout') as HTMLElement).click();
    expect(root.querySelector('h1')!.textContent).toBe('Water');
    expect((inside(root, 'flatwhite-pump-card').querySelector('.more') as HTMLElement).hidden).toBe(false);
  });
  test('a tank level is shown in the room row without making the room count as active', () => {
    const quiet = show(hass({ 'sensor.level': [80], 'switch.pump': ['off'] }));
    expect(quiet.querySelector('.room-detail')!.textContent).toBe('Main 80%');
    expect(quiet.querySelector('.rooms-summary')!.textContent).toBe('All quiet');
    (quiet.querySelector('.room-open') as HTMLElement).click();
    expect(quiet.textContent).toContain('Main 80%');
    expect(quiet.textContent).not.toContain('Nothing connected here yet');
    const pumping = show(hass({ 'sensor.level': [80], 'switch.pump': ['on'] }));
    expect(pumping.querySelector('.rooms-summary')!.textContent).toBe('1 active');
  });
  test('the room names scroll inside the bar, so its rim stays around them', () => {
    const bar = show(hass({})).querySelector('main > .dock-bar')!;
    expect([...bar.children].map(c => c.className)).toEqual(['dock']);
    expect(bar.querySelectorAll('.dock > .nav-item').length).toBe(2);
  });
  test('with `control: admin` only an administrator gets the pump button', () => {
    for (const is_admin of [true, false]) {
      const pump = new cards.pump(); pump.setAttribute('expanded', ''); pump.setConfig({ switch: 'switch.pump', control: 'admin' }); document.body.append(pump);
      pump.hass = hass({ 'switch.pump': ['off'] }, { user: { name: 'Sam', is_admin } });
      expect((pump.shadowRoot!.querySelector('.switch') as HTMLElement).hidden).toBe(!is_admin);
    }
  });
  test('the pump button needs a second tap within four seconds', () => {
    const calls: any[] = [];
    const root = show(hass({ 'switch.pump': ['off'] }, { callService: async (...a: any[]) => { calls.push(a.slice(0, 3)); } } as any));
    ([...root.querySelectorAll('.nav-item')].find(n => n.textContent!.startsWith('Water')) as HTMLElement).click();
    const press = () => (inside(root, 'flatwhite-pump-card').querySelector('.switch') as HTMLElement).click();
    press();
    expect(calls).toEqual([]);
    setSystemTime(new Date(NOW + 5000));
    press();
    expect(calls).toEqual([]);
    setSystemTime(new Date(NOW + 7000));
    press();
    expect(calls).toEqual([['switch', 'turn_on', { entity_id: 'switch.pump' }]]);
  });
});
