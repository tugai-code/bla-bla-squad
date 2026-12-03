import { describe, expect, it } from 'vitest';
import { addDiagnostic, getDiagnostics, subscribeDiagnostics } from './diagnostics';

describe('diagnostics store', () => {
  it('keeps the snapshot stable between changes', () => {
    expect(getDiagnostics()).toBe(getDiagnostics());
  });

  it('publishes a new snapshot only for a new entry', () => {
    const before = getDiagnostics();
    const listener = () => undefined;
    const unsubscribe = subscribeDiagnostics(listener);
    addDiagnostic('info', 'diagnostics-test');
    expect(getDiagnostics()).not.toBe(before);
    expect(getDiagnostics().at(-1)?.message).toBe('diagnostics-test');
    unsubscribe();
  });
});
