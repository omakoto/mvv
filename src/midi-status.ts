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
    #channelMasks = new Uint16Array(NOTES_COUNT);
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
        const data1 = ev.data1;
        const data2 = ev.data2;
        const chBit = 1 << ev.channel;

        if (ev.isNoteOn) {
            if (data1 < 0 || data1 >= NOTES_COUNT) {
                return;
            }
            const wasOn = this.#channelMasks[data1]! !== 0;
            this.#channelMasks[data1]! |= chBit;
            if (wasOn) {
                return; // Already held on at least one channel
            }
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
            this.#channelMasks[data1]! &= ~chBit;
            const n = this.#notes[data1]!;
            if (!n.noteOn || this.#channelMasks[data1]! !== 0) {
                return; // Already off or still held on another channel
            }
            this.#offNoteCountInTick++;
            n.noteOn = false;

            n.offTick = this.#tick;
            n.offTime = this.#now();

            this.#lastNoteOffTick = this.#tick;

        } else if (status === 176) { // Control Change
            switch (data1) {
                case 64: // Damper pedal (sustain)
                    this.#damperPedal = data2;
                    break;
                case 66: // Sostenuto pedal
                    this.#sostenuto = data2;
                    break;
                case 121: // Reset All Controllers
                    this.#damperPedal = 0;
                    this.#sostenuto = 0;
                    break;
                case 120: // All Sound Off
                case 123: // All Notes Off
                    for (let i = 0; i < NOTES_COUNT; i++) {
                        if ((this.#channelMasks[i]! & chBit) !== 0) {
                            this.#channelMasks[i]! &= ~chBit;
                            const n = this.#notes[i]!;
                            if (n.noteOn && this.#channelMasks[i]! === 0) {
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
        for (let i = 0; i < NOTES_COUNT; i++) {
            this.#notes[i] = new MidiRenderingNoteStatus();
        }
        this.#channelMasks.fill(0);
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
