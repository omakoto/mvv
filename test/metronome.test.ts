import { describe, it, expect, vi } from 'vitest';
import { BpmManager, Metronome, MetronomeOptions } from '../src/metronome.js';

function makeOptions(overrides: Partial<MetronomeOptions> = {}): MetronomeOptions {
    const opts = new MetronomeOptions();
    Object.assign(opts, overrides);
    return opts;
}

describe('MetronomeOptions', () => {
    it('copies all properties independently and parses from JSON', () => {
        const opts = makeOptions({
            bpm: 96,
            beats: 3,
            subBeats: 2,
            automaticIncrease: true,
            increaseAfterBars: 4,
            increaseBpm: 5,
            increaseMaxBpm: 140,
        });

        const clone = opts.copy();
        expect(clone).not.toBe(opts);
        expect(clone).toEqual(opts);

        const parsed = MetronomeOptions.fromJson(JSON.stringify(opts));
        expect(parsed).toBeInstanceOf(MetronomeOptions);
        expect(parsed).toEqual(opts);
    });

    it('validates and clamps out-of-range or invalid values in fromJson() (M3.1)', () => {
        const parsed = MetronomeOptions.fromJson(JSON.stringify({
            bpm: 9999,
            beats: 0,
            subBeats: -5,
            automaticIncrease: true,
            increaseAfterBars: -1,
            increaseAfterSeconds: 'bad',
            increaseBpm: 999,
            increaseMaxBpm: 1,
            automaticDecrease: true,
            decreaseAfterBars: 0,
            decreaseAfterSeconds: 0,
            decreaseBpm: -2,
            decreaseMinBpm: 999,
        }));
        expect(parsed.bpm).toBe(500);
        expect(parsed.beats).toBe(1);
        expect(parsed.subBeats).toBe(0);
        expect(parsed.increaseAfterBars).toBe(0);
        expect(parsed.increaseAfterSeconds).toBe(0);
        expect(parsed.increaseBpm).toBe(999);
        expect(parsed.increaseMaxBpm).toBe(1);
        expect(parsed.decreaseBpm).toBe(0);
        expect(parsed.decreaseMinBpm).toBe(500);
    });
});

describe('BpmManager', () => {
    it('clamps invalid values, collapses equal beats/subBeats, and computes intervalSec', () => {
        const clamped = new BpmManager(makeOptions({ bpm: 2, beats: 0, subBeats: 0 }));
        expect(clamped.bpm).toBe(10);
        expect(clamped.beats).toBe(1);
        expect(clamped.subBeats).toBe(1);
        expect(clamped.cycle).toBe(1);
        expect(clamped.intervalSec).toBeCloseTo(6.0);

        // When beats === subBeats, subBeats resets to 1
        const same = new BpmManager(makeOptions({ bpm: 120, beats: 4, subBeats: 4 }));
        expect(same.subBeats).toBe(1);
        expect(same.cycle).toBe(4);
        expect(same.intervalSec).toBeCloseTo(0.5);

        // Polyrhythm 4 against 3 at 120 BPM: measure = 2s, cycle = lcm(4,3) = 12 -> interval = 2/12 s
        const poly = new BpmManager(makeOptions({ bpm: 120, beats: 4, subBeats: 3 }));
        expect(poly.cycle).toBe(12);
        expect(poly.intervalSec).toBeCloseTo(2 / 12);

        // Non-coprime polyrhythm 6 against 4 uses lcm(6,4) = 12 instead of 24 (M3.2)
        const nonCoprime = new BpmManager(makeOptions({ bpm: 120, beats: 6, subBeats: 4 }));
        expect(nonCoprime.cycle).toBe(12);
        expect(nonCoprime.intervalSec).toBeCloseTo(3 / 12);
    });

    it('does not snap manual tempo boost downward on auto-increase', () => {
        const mgr = new BpmManager(makeOptions({
            bpm: 100,
            beats: 1,
            subBeats: 1,
            automaticIncrease: true,
            increaseAfterBars: 1,
            increaseBpm: 5,
            increaseMaxBpm: 120,
        }), () => 0);

        // Manually boost above increaseMaxBpm -> auto-increase must NOT pull BPM back down to 120
        mgr.adjustTempo(40);
        expect(mgr.bpm).toBe(140);
        mgr.advance(); // bar 0
        mgr.advance(); // bar 1
        expect(mgr.bpm).toBe(140);
    });

    it('adjusts tempo with clamping between 10 and 500 BPM and ignores 0', () => {
        const mgr = new BpmManager(makeOptions({ bpm: 120, beats: 4, subBeats: 1 }));
        mgr.adjustTempo(0);
        expect(mgr.bpm).toBe(120);

        mgr.adjustTempo(60);
        expect(mgr.bpm).toBe(180);
        expect(mgr.intervalSec).toBeCloseTo(60 / 180);

        mgr.adjustTempo(1000);
        expect(mgr.bpm).toBe(500);

        mgr.adjustTempo(-1000);
        expect(mgr.bpm).toBe(10);
    });

    it('cycles posInCycle from 0 to cycle - 1', () => {
        const mgr = new BpmManager(makeOptions({ bpm: 120, beats: 3, subBeats: 1 }));
        const positions: number[] = [];
        for (let i = 0; i < 6; i++) {
            positions.push(mgr.posInCycle);
            mgr.advance();
        }
        expect(positions).toEqual([0, 1, 2, 0, 1, 2]);
    });

    it('automatically increases BPM after N bars and transitions to decrease when both enabled', () => {
        const opts = makeOptions({
            bpm: 100,
            beats: 2,
            subBeats: 1,
            automaticIncrease: true,
            increaseAfterBars: 1,
            increaseBpm: 10,
            increaseMaxBpm: 115,
            automaticDecrease: true,
            decreaseAfterBars: 1,
            decreaseBpm: 10,
            decreaseMinBpm: 105,
        });
        const mgr = new BpmManager(opts, () => 0);

        // Bar 0: pos 0 -> bar becomes 0 (delta 0, no change), pos 1
        mgr.advance();
        mgr.advance();
        expect(mgr.bpm).toBe(100);

        // Bar 1: pos 0 -> bar becomes 1 (delta 1 >= 1) -> 110 BPM
        mgr.advance();
        expect(mgr.bpm).toBe(110);
        mgr.advance();

        // Bar 2: pos 0 -> bar becomes 2 -> capped at 115 BPM, flips to decreasing mode
        mgr.advance();
        expect(mgr.bpm).toBe(115);
        mgr.advance();

        // Bar 3: pos 0 -> decreases by 10 to 105 BPM (min), flips back to increasing mode
        mgr.advance();
        expect(mgr.bpm).toBe(105);
        mgr.advance();

        // Bar 4: pos 0 -> increases again to 115 BPM
        mgr.advance();
        expect(mgr.bpm).toBe(115);
    });

    it('automatically increases and decreases BPM after elapsed seconds', () => {
        let nowMs = 0;
        const opts = makeOptions({
            bpm: 120,
            beats: 1,
            subBeats: 1,
            automaticIncrease: true,
            increaseAfterSeconds: 5,
            increaseBpm: 20,
            increaseMaxBpm: 140,
        });
        const mgr = new BpmManager(opts, () => nowMs);

        nowMs = 4999;
        mgr.advance();
        expect(mgr.bpm).toBe(120);

        nowMs = 5000;
        mgr.advance();
        expect(mgr.bpm).toBe(140);

        // Reached max without automaticDecrease -> stops changing
        nowMs = 20000;
        mgr.advance();
        expect(mgr.bpm).toBe(140);
    });
});

describe('Metronome', () => {
    function createMockTone() {
        const triggerAttackRelease = vi.fn();
        const scheduledBeats: Array<{ cb: (time: number) => void; when: any }> = [];
        const drawCallbacks: Array<() => void> = [];

        class MockPolySynth {
            toDestination() {
                return { triggerAttackRelease };
            }
        }

        const tone = {
            Synth: class {},
            PolySynth: MockPolySynth,
            start: vi.fn(),
            Transport: {
                seconds: 0,
                start: vi.fn(),
                stop: vi.fn(),
                cancel: vi.fn(),
                scheduleOnce: vi.fn((cb: (time: number) => void, when: any) => {
                    scheduledBeats.push({ cb, when });
                }),
            },
            Draw: {
                schedule: vi.fn((cb: () => void) => {
                    drawCallbacks.push(cb);
                }),
            },
        };

        return { tone, triggerAttackRelease, scheduledBeats, drawCallbacks };
    }

    it('starts, schedules beats with accents and polyrhythm sub-beats, adjusts tempo, and stops', () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const { tone, triggerAttackRelease, scheduledBeats, drawCallbacks } = createMockTone();
        const beatLines: number[] = [];

        const metronome = new Metronome({
            tone,
            onBeatLine: (lineType) => beatLines.push(lineType),
            now: () => 0,
        });

        const opts = makeOptions({ bpm: 120, beats: 2, subBeats: 3 });
        metronome.start(opts);
        expect(metronome.isPlaying).toBe(true);
        expect(metronome.currentBpm).toBe(120);
        expect(tone.start).toHaveBeenCalledTimes(1);
        expect(scheduledBeats).toHaveLength(1);

        // Calling start again while playing is a no-op
        metronome.start(opts);
        expect(tone.start).toHaveBeenCalledTimes(1);

        // Execute 6 ticks of a 2:3 polyrhythm (cycle = 6):
        // pos 0: both sub-beat (0%2==0 -> E6) and main beat (0%3==0 -> A5 accent), lineType=0
        // pos 1: neither
        // pos 2: sub-beat (2%2==0 -> E5), lineType=2
        // pos 3: main beat (3%3==0 -> A4), lineType=1
        // pos 4: sub-beat (4%2==0 -> E5), lineType=2
        // pos 5: neither
        for (let i = 0; i < 6; i++) {
            scheduledBeats[i]!.cb(i * 0.1);
        }
        drawCallbacks.forEach(fn => fn());

        expect(beatLines).toEqual([0, 2, 1, 2]);
        expect(triggerAttackRelease.mock.calls.map(c => c[0])).toEqual(['E6', 'A5', 'E5', 'A4', 'E5']);

        metronome.adjustTempo(10);
        expect(metronome.currentBpm).toBe(130);

        metronome.stop();
        expect(metronome.isPlaying).toBe(false);
        expect(tone.Transport.stop).toHaveBeenCalledTimes(1);
        expect(tone.Transport.cancel).toHaveBeenCalledTimes(2);

        // Queued lookahead Draw callbacks do not fire after stop()
        const countAfterStop = beatLines.length;
        drawCallbacks.forEach(fn => fn());
        expect(beatLines).toHaveLength(countAfterStop);

        // Calling stop when already stopped is a no-op
        metronome.stop();
        expect(tone.Transport.stop).toHaveBeenCalledTimes(1);
    });

    it('handles missing tone safely, async tone.start(), and skips past-due ticks after tab throttling (M3.2)', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});

        // !tone null safety
        const nullMetronome = new Metronome({ tone: null, now: () => 0 });
        expect(() => nullMetronome.start(makeOptions({ bpm: 120, beats: 4, subBeats: 1 }))).not.toThrow();
        expect(nullMetronome.isPlaying).toBe(false);

        // Async tone.start() promise rejection is handled safely
        const { tone, scheduledBeats, triggerAttackRelease } = createMockTone();
        let resolveStart!: () => void;
        tone.start = vi.fn(() => new Promise<void>((res) => { resolveStart = res; }));
        const metronome = new Metronome({ tone, now: () => 0 });
        metronome.start(makeOptions({ bpm: 120, beats: 4, subBeats: 1 }));
        expect(scheduledBeats).toHaveLength(0);
        resolveStart();
        await Promise.resolve();
        expect(scheduledBeats).toHaveLength(1);

        // Background-tab throttling: if Transport.seconds is far ahead of next beat, advance past-due ticks
        tone.Transport.seconds = 6.0; // 6s ahead of 0.5s interval
        scheduledBeats[0]!.cb(0);
        const lastScheduled = scheduledBeats[scheduledBeats.length - 1]!;
        expect(lastScheduled.when).toBe(6.0);

        // The 11 skipped ticks still advanced the beat position: the tick at 6.0s is tick #12
        // (4 beats/bar at 0.5s), the downbeat of bar 4, so it is accented.
        triggerAttackRelease.mockClear();
        lastScheduled.cb(6.0);
        expect(triggerAttackRelease).toHaveBeenCalledWith("A5", 0.05, 6.0, 0.8);
        metronome.stop();
    });

    it('BpmManager.skipTicks validates non-finite, non-positive, and fractional counts and wraps cleanly', () => {
        const mgr = new BpmManager(makeOptions({ bpm: 120, beats: 4, subBeats: 1 }), () => 0);
        mgr.skipTicks(0);
        mgr.skipTicks(-5);
        mgr.skipTicks(NaN);
        mgr.skipTicks(Infinity);
        expect(mgr.posInCycle).toBe(0);

        // Fractional count is truncated to a whole integer; modulo wraps around cycle
        mgr.skipTicks(5.9);
        expect(mgr.posInCycle).toBe(1);
        mgr.skipTicks(3);
        expect(mgr.posInCycle).toBe(0);
    });

    it('catches up cleanly after multi-hour sleep with extreme polyrhythm without looping millions of times', () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});

        // Fixed tempo: 500 BPM, 7 beats, 32 sub-beats -> cycle=224, measure=0.84s, interval=0.00375s.
        // 36,036s = 42,900 full bars (9,609,600 ticks, % 224 === 0), landing on an accented downbeat.
        const fixed = createMockTone();
        const fixedMetro = new Metronome({ tone: fixed.tone, now: () => 0 });
        fixedMetro.start(makeOptions({ bpm: 500, beats: 7, subBeats: 32 }));
        fixed.tone.Transport.seconds = 36_036;
        fixed.scheduledBeats[0]!.cb(0);
        const nextFixed = fixed.scheduledBeats[fixed.scheduledBeats.length - 1]!;
        expect(nextFixed.when).toBeGreaterThanOrEqual(36_036);
        fixed.triggerAttackRelease.mockClear();
        nextFixed.cb(nextFixed.when);
        expect(fixed.triggerAttackRelease).toHaveBeenCalledWith("E6", 0.05, nextFixed.when, 0.8);
        expect(fixed.triggerAttackRelease).toHaveBeenCalledWith("A5", 0.05, nextFixed.when, 0.8);
        fixedMetro.stop();

        // Ping-pong auto-tempo (never hits mode=0): bounded step cap + O(1) jump finishes instantaneously.
        const auto = createMockTone();
        const autoMetro = new Metronome({ tone: auto.tone, now: () => 0 });
        autoMetro.start(makeOptions({
            bpm: 120,
            beats: 4,
            subBeats: 1,
            automaticIncrease: true,
            increaseAfterBars: 1,
            increaseBpm: 5,
            increaseMaxBpm: 160,
            automaticDecrease: true,
            decreaseAfterBars: 1,
            decreaseBpm: 5,
            decreaseMinBpm: 100,
        }));
        auto.tone.Transport.seconds = 36_000;
        auto.scheduledBeats[0]!.cb(0);
        const nextAuto = auto.scheduledBeats[auto.scheduledBeats.length - 1]!;
        expect(nextAuto.when).toBeGreaterThanOrEqual(36_000);
        expect(autoMetro.currentBpm).toBeGreaterThanOrEqual(100);
        expect(autoMetro.currentBpm).toBeLessThanOrEqual(160);
        autoMetro.stop();

        // Non-finite or huge Transport.seconds does not hang or corrupt beat scheduling.
        for (const badSec of [NaN, Infinity, -Infinity, Number.MAX_VALUE, 1e18 + 9000]) {
            const edge = createMockTone();
            const edgeMetro = new Metronome({ tone: edge.tone, now: () => 0 });
            edgeMetro.start(makeOptions({ bpm: 120, beats: 4, subBeats: 1 }));
            edge.tone.Transport.seconds = badSec;
            edge.scheduledBeats[0]!.cb(0);
            const scheduled = edge.scheduledBeats[edge.scheduledBeats.length - 1]!;
            expect(Number.isFinite(scheduled.when)).toBe(true);
            edgeMetro.stop();
        }
    });
});
