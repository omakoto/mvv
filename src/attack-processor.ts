/**
 * @file attack-processor.ts
 * @description An AudioWorkletProcessor that processes real-time microphone/audio input
 * to detect sudden volume onset spikes ("attacks").
 * 
 * This is built entirely on the vanilla browser Web Audio API.
 * 
 * How it works:
 * 1. Runs in the browser's background audio thread as a standard Web Audio AudioWorklet.
 * 2. The `process` method is called automatically with incoming audio buffers (usually blocks of 128 samples).
 * 3. It calculates the peak absolute amplitude (`maxVal`) of the current audio block.
 * 4. If the peak amplitude in the *previous* block was below the threshold (`0.1`) and the current
 *    peak amplitude is at or above the threshold, a volume "attack" (onset) is detected.
 * 5. Upon detection, it posts an message (`{ type: 'attack' }`) back to the main thread's host node
 *    via the standard `port.postMessage` API, triggering a visual highlight line in the visualizer.
 * 6. Returns `true` to keep the Web Audio processor instance alive.
 * 
 * Lifespan & UI Toggle:
 * - Disabled by default (it is not always running).
 * - Managed and controlled by the `AudioProcessor` class in `audio-processor.ts`.
 * - Toggled on/off in the host application via the 'I' key shortcut.
 * - Activating it prompts the user for microphone permissions and loads this worklet module.
 * - Deactivating it closes the AudioContext, disconnects the audio stream, and shuts down this processor.
 */

export class AttackProcessor extends AudioWorkletProcessor {
    private isLoud = false;
    private holdoffSamplesRemaining = 0;
    private readonly attackThreshold = 0.1;
    // Lower release threshold provides hysteresis so low-frequency waves do not chatter across zero crossings.
    private readonly releaseThreshold = 0.05;
    private readonly holdoffSeconds = 0.035;

    process(inputs: Float32Array[][], _outputs: Float32Array[][], _parameters: Record<string, Float32Array>): boolean {
        const input = inputs[0];
        if (!input || input.length === 0) {
            return true;
        }

        let maxVal = 0;
        let blockLength = 0;

        for (let ch = 0; ch < input.length; ch++) {
            const channelData = input[ch];
            if (!channelData) {
                continue;
            }
            if (channelData.length > blockLength) {
                blockLength = channelData.length;
            }
            for (let i = 0; i < channelData.length; i++) {
                const absVal = Math.abs(channelData[i]!);
                if (absVal > maxVal) {
                    maxVal = absVal;
                }
            }
        }

        if (blockLength === 0) {
            return true;
        }

        if (this.holdoffSamplesRemaining > 0) {
            this.holdoffSamplesRemaining = Math.max(0, this.holdoffSamplesRemaining - blockLength);
        }

        if (!this.isLoud) {
            if (maxVal >= this.attackThreshold && this.holdoffSamplesRemaining === 0) {
                this.isLoud = true;
                const sr = typeof sampleRate === 'number' && sampleRate > 0 ? sampleRate : 48000;
                this.holdoffSamplesRemaining = Math.ceil(sr * this.holdoffSeconds);
                this.port.postMessage({ type: 'attack' });
            }
        } else if (maxVal < this.releaseThreshold) {
            this.isLoud = false;
        }

        return true; // Keep processor alive
    }
}

if (typeof registerProcessor === 'function') {
    try {
        registerProcessor('attack-processor', AttackProcessor);
    } catch (e) {
        console.error(e);
    }
}
