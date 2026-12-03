import { describe, expect, it } from 'vitest';
import { typograf } from './typograf';

const nbsp = '\u00a0';

describe('typograf', () => {
  it('replaces quotes, dashes and ellipses', () => {
    expect(typograf('Он сказал: "Это "Типограф"...".')).toBe('Он сказал: «Это „Типограф“…».');
    expect(typograf('Текст - с тире')).toBe(`Текст — с${nbsp}тире`);
  });

  it('joins short words and measurements with non-breaking spaces', () => {
    expect(typograf('в комнату и к другу')).toBe(`в${nbsp}комнату и${nbsp}к${nbsp}другу`);
    expect(typograf('за 15 секунд, 48 кГц')).toBe(`за${nbsp}15${nbsp}секунд, 48${nbsp}кГц`);
  });

  it('normalizes whitespace and number ranges', () => {
    expect(typograf('Лишние  пробелы , 1995 - 2026')).toBe('Лишние пробелы, 1995–2026');
  });

  it('preserves technical values', () => {
    expect(typograf('Push-to-talk 192.168.1.20:45820 100%')).toBe('Push-to-talk 192.168.1.20:45820 100%');
  });

  it('is idempotent', () => {
    const value = typograf('В "комнате" и за 15 секунд...');
    expect(typograf(value)).toBe(value);
  });
});
