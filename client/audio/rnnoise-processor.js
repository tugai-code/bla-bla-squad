const RNNOISE_FRAME_SIZE = 480;

class BlaBlaSquadRNNoiseProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = createRNNWasmModuleSync();
    this.state = this.module._rnnoise_create(null);
    this.inputPointer = this.module._malloc(RNNOISE_FRAME_SIZE * 4);
    this.outputPointer = this.module._malloc(RNNOISE_FRAME_SIZE * 4);
    if (!this.state || !this.inputPointer || !this.outputPointer) {
      throw new Error('RNNoise memory allocation failed');
    }
    this.pendingInput = new Float32Array(RNNOISE_FRAME_SIZE);
    this.pendingInputLength = 0;
    this.outputQueue = new Float32Array(RNNOISE_FRAME_SIZE * 8);
    this.outputRead = 0;
    this.outputLength = 0;
    this.active = true;
    this.port.onmessage = (event) => {
      if (event.data?.type === 'close') {
        this.destroy();
      }
    };
  }

  destroy() {
    if (!this.active) return;
    this.active = false;
    this.module._rnnoise_destroy(this.state);
    this.module._free(this.inputPointer);
    this.module._free(this.outputPointer);
  }

  process(inputs, outputs) {
    if (!this.active) return false;
    const input = inputs[0]?.[0];
    const outputChannels = outputs[0];
    if (!input || !outputChannels?.length) return this.active;

    for (const sample of input) {
      this.pendingInput[this.pendingInputLength++] = Number.isFinite(sample)
        ? Math.max(-1, Math.min(1, sample))
        : 0;
      if (this.pendingInputLength === RNNOISE_FRAME_SIZE) {
        this.processFrame();
        this.pendingInputLength = 0;
      }
    }

    for (const channel of outputChannels) {
      for (let index = 0; index < channel.length; index++) {
        channel[index] = this.outputLength > 0 ? this.dequeueOutput() : 0;
      }
    }
    return this.active;
  }

  processFrame() {
    this.module.HEAPF32.set(this.pendingInput, this.inputPointer / 4);
    this.module._rnnoise_process_frame(
      this.state,
      this.outputPointer,
      this.inputPointer,
    );
    const output = this.module.HEAPF32.subarray(
      this.outputPointer / 4,
      this.outputPointer / 4 + RNNOISE_FRAME_SIZE,
    );
    for (let index = 0; index < output.length; index++) {
      const sample = output[index];
      if (!Number.isFinite(sample)) throw new Error('RNNoise produced invalid audio');
      this.enqueueOutput(Math.max(-1, Math.min(1, sample)));
    }
  }

  enqueueOutput(sample) {
    if (this.outputLength === this.outputQueue.length) {
      this.outputRead = (this.outputRead + 1) % this.outputQueue.length;
      this.outputLength--;
    }
    const write = (this.outputRead + this.outputLength) % this.outputQueue.length;
    this.outputQueue[write] = sample;
    this.outputLength++;
  }

  dequeueOutput() {
    const sample = this.outputQueue[this.outputRead];
    this.outputRead = (this.outputRead + 1) % this.outputQueue.length;
    this.outputLength--;
    return sample;
  }
}

registerProcessor('bla-bla-squad-rnnoise', BlaBlaSquadRNNoiseProcessor);
