import { afterAll, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
const { rainAmount, tempColor } = await import('../src/weather');

describe('Weather in the units the weather entity reports', () => {
  test('inches keep their decimals and their name', () => {
    expect(rainAmount(1.81, 'in')).toBe('1.8 in');
    expect(rainAmount(0.39, 'in')).toBe('0.39 in');
    expect(rainAmount(0.01, 'in')).toBe('');
    expect(rainAmount(0.13, 'in', true)).toBe('0.13');
    expect(rainAmount(undefined, 'in')).toBe('');
  });
  test('millimetres read as before', () => {
    expect(rainAmount(1.81, 'mm')).toBe('2 mm');
    expect(rainAmount(0.4, undefined)).toBe('');
    expect(rainAmount(0.4, undefined, true)).toBe('0.4');
  });
  test('50 °F has the colour of 10 °C, not of a heatwave', () => {
    expect(tempColor(50, '°F')).toBe(tempColor(10, '°C'));
    expect(tempColor(50, '°F')).not.toBe(tempColor(50, '°C'));
  });
});
