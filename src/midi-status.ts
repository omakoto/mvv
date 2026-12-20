/**
 * @file midi-status.ts
 * @description Tracks active MIDI note state, velocities, pedal depths, and tick-based
 * visibility compensation for short trigger notes.
 */

'use strict';

import { NOTES_COUNT, SHORTEST_NOTE_LENGTH } from './config.js';
import { MidiEvent } from './smf.js';

export class MidiRenderingNoteStatus {
    noteOn: boolean = false;
    note: number = 0;
    velocity: number = 0;

    onTick: number = 0;
    offTick: number = 0;

    // Timestamps recorded via the clock (default: performance.now()).
    onTime: number = 0;
    offTime: number = 0;

    constructor() {
        this.reset();
    }

    reset(): void {
        this.noteOn = false;
        this.note = 0;
        this.velocity = 0;
        this.onTick = -99999;
        this.offTick = -99999;
        this.onTime = 0;
        this.offTime = 0;
    }

    copy(): MidiRenderingNoteStatus {
        const copy = new MidiRenderingNoteStatus();
        Object.assign(copy, this);
        return copy;
    }
}

export interface MidiRenderingStatusOptions {
    onActivity?: () => void;
    now?: () => number;
}

export class MidiRenderingStatus {
    #tick = 0;
    #notes: Array<MidiRenderingNoteStatus> = [];
    // 16-bit per-channel active bitmask for each MIDI pitch (0..127) to handle multi-channel unison notes.
    #noteChannels = new Uint16Array(NOTES_COUNT);
    #damperPedal = 0;
    #sostenuto = 0;
    #onNoteCountInTick = 0;
    #offNoteCountInTick = 0;

    #lastNoteOnTick = 0;
    #lastNoteOffTick = 0;

    #onActivity?: () => void;
    #now: () => number;

    constructor(options: MidiRenderingStatusOptions = {}) {
        this.#onActivity = options.onActivity;
        this.#now = options.now ?? (() => performance.now());
        this.reset();
    }

    setOnActivity(callback: () => void): void {
        this.#onActivity = callback;
    }

    get currentTick(): number {
        return this.#tick;
    }

    onMidiMessage(ev: MidiEvent): void {
        const status = ev.status;
        const channelBit = 1 << ev.channel;
        const data1 = ev.data1;
        const data2 = ev.data2;

        if (ev.isNoteOn) {
            if (data1 < 0 || data1 >= NOTES_COUNT) {
                return;
            }
            if ((this.#noteChannels[data1]! & channelBit) !== 0) {
                return; // Already on on this channel
            }
            this.#noteChannels[data1]! |= channelBit;
            const n = this.#notes[data1]!;
            this.#onNoteCountInTick++;
            n.noteOn = true;
            n.velocity = Math.min(127, Math.max(0, data2));
            n.note = data1;

            n.onTick = this.#tick;
            n.onTime = this.#now();

            this.#lastNoteOnTick = this.#tick;

        } else if (ev.isNoteOff) {
            if (data1 < 0 || data1 >= NOTES_COUNT) {
                return;
            }
            this.#noteChannels[data1]! &= ~channelBit;
            if (this.#noteChannels[data1] !== 0) {
                return; // Still held on another channel
            }
            const n = this.#notes[data1]!;
            if (!n.noteOn) {
                return; // Already off
            }
            this.#offNoteCountInTick++;
            n.noteOn = false;

            n.offTick = this.#tick;
            n.offTime = this.#now();

            this.#lastNoteOffTick = this.#tick;

        } else if (status === 0xB0) { // Control Change
            switch (data1) {
                case 64: // Damper pedal (sustain)
                // Digital wind instruments have no damper pedal and send their breath level as
                // CC#11 (Expression), so it is shown as the pedal background to visualize phrasing.
                // Note that GM files that set CC#11 will also show it as a pedal.
                case 11: // Expression
                    this.#damperPedal = Math.min(127, Math.max(0, data2));
                    break;
                case 66: // Sostenuto pedal
                    this.#sostenuto = Math.min(127, Math.max(0, data2));
                    break;
                case 121: // Reset All Controllers
                    this.#damperPedal = 0;
                    this.#sostenuto = 0;
                    break;
                case 123: // All Notes Off (for this channel)
                    for (let i = 0; i < NOTES_COUNT; i++) {
                        if ((this.#noteChannels[i]! & channelBit) !== 0) {
                            this.#noteChannels[i]! &= ~channelBit;
                            if (this.#noteChannels[i] === 0 && this.#notes[i]!.noteOn) {
                                const n = this.#notes[i]!;
                                this.#offNoteCountInTick++;
                                n.noteOn = false;
                                n.offTick = this.#tick;
                                n.offTime = this.#now();
                                this.#lastNoteOffTick = this.#tick;
                            }
                        }
                    }
                    break;
            }
        }
        this.#onActivity?.();
    }

    reset(): void {
        this.#tick = 0;
        this.#notes = new Array(NOTES_COUNT);
        this.#noteChannels.fill(0);
        for (let i = 0; i < NOTES_COUNT; i++) {
            this.#notes[i] = new MidiRenderingNoteStatus();
        }
        this.#damperPedal = 0;
        this.#sostenuto = 0;
        this.#onNoteCountInTick = 0;
        this.#offNoteCountInTick = 0;
        this.#lastNoteOnTick = 0;
        this.#lastNoteOffTick = 0;
    }

    afterDraw(_time: number): void {
        this.#tick++;
        this.#onNoteCountInTick = 0;
        this.#offNoteCountInTick = 0;
    }

    get onNoteCountInTick(): number {
        return this.#onNoteCountInTick;
    }

    get offNoteCountInTick(): number {
        return this.#offNoteCountInTick;
    }

    get damperPedal(): number {
        return this.#damperPedal;
    }

    get sostenuto(): number {
        return this.#sostenuto;
    }

    getNote(noteIndex: number): MidiRenderingNoteStatus {
        const n = this.#notes[noteIndex]!;

        if (n.noteOn) {
            return n;
        } else if ((this.#tick - n.onTick) <= SHORTEST_NOTE_LENGTH) {
            // Keep very short notes visible for at least SHORTEST_NOTE_LENGTH ticks
            // without mutating the underlying off-timestamp fields.
            const copy = n.copy();
            copy.noteOn = true;
            return copy;
        } else {
            return n;
        }
    }

    needsAnimation(): boolean {
        return (this.#tick - this.#lastNoteOnTick) <= SHORTEST_NOTE_LENGTH ||
            (this.#tick - this.#lastNoteOffTick) <= SHORTEST_NOTE_LENGTH;
    }

    isJustPressed(noteIndex: number): boolean {
        const n = this.#notes[noteIndex]!;
        // A note is "just pressed" if its on-tick is the current tick,
        // even if it was already released within the same tick.
        return n.onTick === this.#tick;
    }

    /**
     * Returns info for all notes currently considered "on", including their press timestamp.
     */
    getPressedNotes(): MidiRenderingNoteStatus[] {
        const pressed: MidiRenderingNoteStatus[] = [];
        for (let i = 0; i < NOTES_COUNT; i++) {
            const n = this.getNote(i);
            if (n.noteOn) {
                pressed.push(n);
            }
        }
        return pressed;
    }

    getLastNoteOffAgeTick(noteIndex: number): number {
        const n = this.#notes[noteIndex]!;
        return this.#tick - n.offTick;
    }
}
