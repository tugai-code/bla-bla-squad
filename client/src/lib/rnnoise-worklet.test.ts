import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

class MockAudioWorkletProcessor {
  port = { onmessage: null as null | ((event: { data: unknown }) => void), postMessage: () => undefined };
}

type WorkletInstance = MockAudioWorkletProcessor & {
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
};

describe('RNNoise AudioWorklet', () => {
  it('buffers 128-sample quanta into 480-sample WASM frames', () => {
    const source = readFileSync(resolve(__dirname, '../../public/generated/rnnoise-worklet.js'), 'utf8')
      .replace('var _scriptDir = import.meta.url;', 'var _scriptDir = "";')
      .replace('export default createRNNWasmModuleSync;', '');
    let Processor: (new () => WorkletInstance) | undefined;
    const createProcessor = new Function('AudioWorkletProcessor', 'registerProcessor', source);
    createProcessor(MockAudioWorkletProcessor, (_name: string, processor: new () => WorkletInstance) => {
      Processor = processor;
    });
    expect(Processor).toBeDefined();
    const processor = new Processor!();
    let producedNonZeroSample = false;

    for (let block = 0; block < 8; block++) {
      const input = new Float32Array(128);
      for (let index = 0; index < input.length; index++) {
        input[index] = Math.sin((block * 128 + index) * 0.08) * 0.1;
      }
      const output = new Float32Array(128);
      expect(processor.process([[input]], [[output]])).toBe(true);
      producedNonZeroSample ||= output.some((sample) => sample !== 0);
    }

    expect(producedNonZeroSample).toBe(true);

    for (let block = 0; block < 2000; block++) {
      const input = new Float32Array(128);
      input.fill(Math.sin(block * 0.03) * 0.05);
      if (block === 0) input[0] = Number.NaN;
      const output = new Float32Array(128);
      expect(processor.process([[input]], [[output]])).toBe(true);
      expect(output.every((sample) => Number.isFinite(sample))).toBe(true);
    }

    processor.port.onmessage?.({ data: { type: 'close' } });
    expect(processor.process([[new Float32Array(128)]], [[new Float32Array(128)]])).toBe(false);
  });
});
