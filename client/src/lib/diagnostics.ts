export interface DiagnosticEntry {
  timestamp: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

const entries: DiagnosticEntry[] = [];
let snapshot: DiagnosticEntry[] = [];
const listeners = new Set<(entries: DiagnosticEntry[]) => void>();

export function addDiagnostic(level: DiagnosticEntry['level'], message: string) {
  entries.push({ timestamp: new Date().toISOString(), level, message });
  if (entries.length > 300) entries.shift();
  snapshot = [...entries];
  listeners.forEach((listener) => listener(snapshot));
}

export function getDiagnostics() {
  return snapshot;
}

export function subscribeDiagnostics(listener: (entries: DiagnosticEntry[]) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function createDiagnosticsReport(settings: unknown, connection: unknown) {
  return JSON.stringify({
    generatedAt: new Date().toISOString(),
    app: { name: 'Bla-Bla Squad', version: '0.1.0' },
    platform: { userAgent: navigator.userAgent, language: navigator.language },
    settings,
    connection,
    entries: snapshot,
  }, null, 2);
}
