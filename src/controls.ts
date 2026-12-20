/**
 * @file controls.ts
 * @description Manages the HTML playback and settings controls interface, mapping user inputs
 * (clicks/dragging) to the core playback coordinator and updating UI indicators in real-time.
 */

'use strict';

import { DEFAULT_PLAY_SPEED_INDEX } from './config.js';

const rollSpeedClasses = ["roll-speed-normal", "roll-speed-fast", "roll-speed-slowest", "roll-speed-slow"];
const playSpeedClasses = [
    "play-speed-0125",
    "play-speed-025",
    "play-speed-050",
    "play-speed-100",
    "play-speed-200",
    "play-speed-400",
    "play-speed-800"
];

export class TimeKeeper {
    #second: number | null = null;
    #text: string | null = null;

    get second(): number | null {
        return this.#second;
    }

    setSecond(second: number): boolean {
        const n = Math.floor(second);
        if (n === this.#second) {
            return false;
        }
        this.#text = null;
        this.#second = n;
        return true;
    }

    getHumanReadable(): string {
        if (this.#text === null) {
            if (this.#second === null) {
                this.#text = "0:00";
            } else {
                const s = this.#second;
                const minutes = Math.floor(s / 60);
                const seconds = s % 60;
                this.#text = minutes + ":" + (seconds < 10 ? "0" + seconds : seconds);
            }
        }
        return this.#text;
    }
}

export interface ControlsCoordinator {
    readonly scrollSpeedIndex: number;
    readonly playSpeedIndex: number;
    readonly isSharpMode: boolean;
    readonly isShowingOctaveLines: boolean;
    readonly isShowingNoteNames: boolean;
    readonly isShowingNoteOffLines: boolean;
    readonly isReplayAvailable: boolean;
    moveToStart(): void;
    togglePlayback(): void;
    startPlayback(): void;
    pause(): void;
    stop(): void;
    rotatePlaySpeed(): void;
    resetPlaySpeed(): void;
    startRecording(): void;
    replayFromAlwaysRecordingBuffer(): void;
    uploadRequested(): void;
    downloadRequested(): void;
    toggleRollFrozen(): void;
    toggleVideoMute(): void;
    setSharpMode(useSharp: boolean): void;
    setShowingOctaveLines(show: boolean): void;
    rotateScrollSpeed(): void;
    toggleNoteNames(): void;
    toggleNoteOffLines(): void;
    toggleMetronome(): void;
    showOutputSelector(): void;
    moveToPercent(percent: number, replayMidi?: boolean): void;
    moveToTime(newTime: number, replayMidi?: boolean): void;
}

export interface ControlsRenderer {
    readonly isRollFrozen: boolean;
    readonly isVideoMuted: boolean;
}

export interface ControlsRecorder {
    readonly isRecording: boolean;
    readonly isPlaying: boolean;
    readonly isPausing: boolean;
    readonly isAnythingRecorded: boolean;
    readonly sections: readonly number[];
    readonly lastEventTimestamp: number;
    readonly currentPlaybackTimestamp: number;
}

export interface ControlsMetronome {
    readonly isPlaying: boolean;
}

export interface ControlsDeps {
    coordinator: ControlsCoordinator;
    renderer: ControlsRenderer;
    recorder: ControlsRecorder;
    metronome: ControlsMetronome;
}

export class Controls {
    #coordinator: ControlsCoordinator;
    #renderer: ControlsRenderer;
    #recorder: ControlsRecorder;
    #metronome: ControlsMetronome;

    #top: JQuery<HTMLElement>;
    #play: JQuery<HTMLElement>;
    #pause: JQuery<HTMLElement>;
    #stop: JQuery<HTMLElement>;
    #playSpeed: JQuery<HTMLElement>;
    #record: JQuery<HTMLElement>;
    #replay: JQuery<HTMLElement>;
    #up: JQuery<HTMLElement>;
    #down: JQuery<HTMLElement>;
    #position: JQuery<HTMLElement>;
    #positionOuter: JQuery<HTMLElement>;
    #positionBar: JQuery<HTMLElement>;
    #sectionMarkersContainer: JQuery<HTMLElement>;
    #freeze: JQuery<HTMLElement>;
    #videoMute: JQuery<HTMLElement>;
    #sharp: JQuery<HTMLElement>;
    #flat: JQuery<HTMLElement>;
    #vlines: JQuery<HTMLElement>;
    #rollSpeed: JQuery<HTMLElement>;
    #notenames: JQuery<HTMLElement>;
    #noteOffLines: JQuery<HTMLElement>;
    #metronomeBtn: JQuery<HTMLElement>;
    #midiOutput: JQuery<HTMLElement>;

    #timestamp: JQuery<HTMLElement>;
    #cachedTimestamp = "";

    #currentTime = new TimeKeeper();
    #totalTime = new TimeKeeper();

    #cachedPercent = 0;
    #lastSectionsKey = "";

    #wasPlayingBeforeDrag = false;
    #isDragging = false;
    #dragPointerId: number | null = null;
    #dragStartX = 0;
    #dragStartLeftPx = 0;

    constructor(deps: ControlsDeps) {
        this.#coordinator = deps.coordinator;
        this.#renderer = deps.renderer;
        this.#recorder = deps.recorder;
        this.#metronome = deps.metronome;

        this.#top = $("#top");
        this.#play = $("#play");
        this.#pause = $("#pause");
        this.#stop = $("#stop");
        this.#playSpeed = $("#play-speed");
        this.#record = $("#record");
        this.#replay = $("#replay");

        this.#up = $("#up");
        this.#down = $("#down");

        this.#position = $("#position");
        this.#positionOuter = $("#position_outer");
        this.#positionBar = $("#position_bar");
        this.#sectionMarkersContainer = $("#section-markers-container");
        this.#freeze = $("#freeze");
        this.#videoMute = $("#video-mute");

        this.#sharp = $("#sharp");
        this.#flat = $("#flat");

        this.#vlines = $("#vlines");
        this.#rollSpeed = $("#roll-speed");
        this.#notenames = $("#notenames");
        this.#noteOffLines = $("#off-lines");

        this.#metronomeBtn = $("#metronome");
        this.#midiOutput = $("#midi-output");

        this.#timestamp = $("#timestamp");

        this.#top.on('click', (ev) => {
            this.#coordinator.moveToStart();
            ev.stopPropagation();
        });
        this.#play.on('click', (ev) => {
            this.#coordinator.togglePlayback();
            ev.stopPropagation();
        });
        this.#pause.on('click', (ev) => {
            this.#coordinator.pause();
            ev.stopPropagation();
        });
        this.#stop.on('click', (ev) => {
            this.#coordinator.stop();
            ev.stopPropagation();
        });
        this.#playSpeed.on('click', (ev) => {
            this.#coordinator.rotatePlaySpeed();
            this.update();
            ev.stopPropagation();
        });
        this.#playSpeed.on('dblclick', (ev) => {
            this.#coordinator.resetPlaySpeed();
            this.update();
            ev.stopPropagation();
        });
        this.#record.on('click', (ev) => {
            this.#coordinator.startRecording();
            ev.stopPropagation();
        });
        this.#replay.on('click', (ev) => {
            this.#coordinator.replayFromAlwaysRecordingBuffer();
            ev.stopPropagation();
        });

        this.#up.on('click', (ev) => {
            this.#coordinator.uploadRequested();
            ev.stopPropagation();
        });
        this.#down.on('click', (ev) => {
            this.#coordinator.downloadRequested();
            ev.stopPropagation();
        });
        this.#freeze.on('click', (ev) => {
            this.#coordinator.toggleRollFrozen();
            this.update();
            ev.stopPropagation();
        });
        this.#videoMute.on('click', (ev) => {
            this.#coordinator.toggleVideoMute();
            this.update();
            ev.stopPropagation();
        });

        this.#sharp.on('click', (ev) => {
            this.#coordinator.setSharpMode(true);
            this.update();
            ev.stopPropagation();
        });

        this.#flat.on('click', (ev) => {
            this.#coordinator.setSharpMode(false);
            this.update();
            ev.stopPropagation();
        });

        this.#vlines.on('click', (ev) => {
            this.#coordinator.setShowingOctaveLines(!this.#coordinator.isShowingOctaveLines);
            this.update();
            ev.stopPropagation();
        });
        this.#rollSpeed.on('click', (ev) => {
            this.#coordinator.rotateScrollSpeed();
            this.update();
            ev.stopPropagation();
        });

        this.#notenames.on('click', (ev) => {
            this.#coordinator.toggleNoteNames();
            this.update();
            ev.stopPropagation();
        });
        this.#noteOffLines.on('click', (ev) => {
            this.#coordinator.toggleNoteOffLines();
            this.update();
            ev.stopPropagation();
        });
        this.#metronomeBtn.on('click', (ev) => {
            this.#coordinator.toggleMetronome();
            this.update();
            ev.stopPropagation();
        });
        this.#midiOutput.on('click', (ev) => {
            this.#coordinator.showOutputSelector();
            ev.stopPropagation();
        });

        // Horizontal pointer scrubbing on the playback position handle.
        const posEl = this.#position[0];
        if (posEl) {
            posEl.addEventListener('pointerdown', (ev) => this.onPositionPointerDown(ev));
            posEl.addEventListener('pointermove', (ev) => this.onPositionPointerMove(ev));
            posEl.addEventListener('pointerup', (ev) => this.onPositionPointerEnd(ev));
            posEl.addEventListener('pointercancel', (ev) => this.onPositionPointerEnd(ev));
        }
        this.#positionBar.on('mousedown', (ev) => this.directJump(ev));
    }

    private removeClasses(control: JQuery<HTMLElement>): void {
        control.removeClass('button-disabled button-activated button-activated-unclickable');
    }

    private disable(control: JQuery<HTMLElement>): void {
        this.removeClasses(control);
        control.addClass('button-disabled');
    }

    private enable(control: JQuery<HTMLElement>): void {
        this.removeClasses(control);
    }

    private activate(control: JQuery<HTMLElement>, activate = true): void {
        this.removeClasses(control);
        if (activate) {
            control.addClass('button-activated');
        }
    }

    private activateUnclickable(control: JQuery<HTMLElement>): void {
        this.removeClasses(control);
        control.addClass('button-activated-unclickable');
    }

    public update(): void {
        this.updateTimestamp();

        // Update section markers on the progress bar only when sections or total duration changed
        const sections = this.#recorder.sections;
        const totalTime = this.#recorder.lastEventTimestamp;
        const sectionsKey = totalTime > 0 ? `${totalTime}:${sections.join(',')}` : "";
        if (sectionsKey !== this.#lastSectionsKey) {
            this.#lastSectionsKey = sectionsKey;
            this.#sectionMarkersContainer.empty();
            if (totalTime > 0) {
                for (const sectionTime of sections) {
                    const percent = (sectionTime / totalTime) * 100;
                    const marker = $('<div class="section-marker"></div>');
                    marker.css('left', percent + '%');
                    this.#sectionMarkersContainer.append(marker);
                }
            }
        }

        // Update control panel button states based on current settings
        this.#rollSpeed.removeClass(rollSpeedClasses.join(' '));
        this.#rollSpeed.addClass(rollSpeedClasses[this.#coordinator.scrollSpeedIndex]!);
        this.activate(this.#rollSpeed, this.#coordinator.scrollSpeedIndex > 0);

        this.#playSpeed.removeClass(playSpeedClasses.join(' '));
        this.#playSpeed.addClass(playSpeedClasses[this.#coordinator.playSpeedIndex]!);
        this.activate(this.#playSpeed, this.#coordinator.playSpeedIndex !== DEFAULT_PLAY_SPEED_INDEX);

        this.activate(this.#freeze, this.#renderer.isRollFrozen);
        this.activate(this.#videoMute, this.#renderer.isVideoMuted);

        this.activate(this.#sharp, this.#coordinator.isSharpMode);
        this.activate(this.#flat, !this.#coordinator.isSharpMode);
        this.activate(this.#vlines, this.#coordinator.isShowingOctaveLines);
        this.activate(this.#notenames, this.#coordinator.isShowingNoteNames);
        this.activate(this.#noteOffLines, this.#coordinator.isShowingNoteOffLines);

        this.activate(this.#metronomeBtn, this.#metronome.isPlaying);

        // Adjust availability of playback controls based on state (playing, paused, recording, etc.)
        if (this.#recorder.isRecording) {
            this.disable(this.#top);
            this.disable(this.#play);
            this.disable(this.#pause);
            this.enable(this.#stop);
            this.activateUnclickable(this.#record);
            this.disable(this.#position);
            this.disable(this.#replay);
            return;
        }

        if (this.#recorder.isPlaying) {
            this.enable(this.#top);
            this.activateUnclickable(this.#play);
            this.enable(this.#pause);
            this.enable(this.#stop);
            this.enable(this.#record);
            this.enable(this.#position);
            this.disable(this.#replay);
            return;
        }

        if (this.#recorder.isPausing) {
            this.enable(this.#top);
            this.enable(this.#play);
            this.enable(this.#pause);
            this.activate(this.#pause);
            this.enable(this.#stop);
            this.enable(this.#record);
            this.enable(this.#position);
            this.disable(this.#replay);
            return;
        }

        this.disable(this.#top);
        this.disable(this.#play);
        this.disable(this.#pause);
        this.disable(this.#stop);
        this.enable(this.#record);

        this.disable(this.#down);
        this.disable(this.#position);

        if (this.#recorder.isAnythingRecorded) {
            this.enable(this.#play);
            this.enable(this.#down);
            this.enable(this.#position);
        }

        if (this.#coordinator.isReplayAvailable) {
            this.enable(this.#replay);
        } else {
            this.disable(this.#replay);
        }
    }

    #setTimestamp(text: string): void {
        if (this.#cachedTimestamp === text) {
            return;
        }
        this.#cachedTimestamp = text;
        this.#timestamp.text(text);
    }

    #setTimePercent(percent: number, force = false): void {
        if (force || this.#cachedPercent !== percent) {
            this.#position.css('left', percent + '%');
            this.#cachedPercent = percent;
        }
    }

    public updateTimestamp(): void {
        if (this.#recorder.isRecording) {
            this.#setTimestamp("-");
            this.#setTimePercent(0);
            return;
        }

        const totalTime = this.#recorder.lastEventTimestamp;
        const currentTime = this.#recorder.currentPlaybackTimestamp;

        if (this.#recorder.isAnythingRecorded) {
            // Evaluate both time keepers to ensure both update even when the first changes.
            const totalTimeChanged = this.#totalTime.setSecond(totalTime / 1000);
            const currentTimeChanged = this.#currentTime.setSecond(currentTime / 1000);

            if (totalTimeChanged || currentTimeChanged) {
                this.#setTimestamp(this.#currentTime.getHumanReadable() + "/" + this.#totalTime.getHumanReadable());
            }
        } else {
            this.#setTimestamp("-");
        }

        let percent = 0;
        if (totalTime > 0) {
            percent = Math.min(100, (currentTime / totalTime) * 100);
        }
        this.#setTimePercent(percent);
    }

    private onPositionPointerDown(ev: PointerEvent): void {
        if (ev.button !== 0 || !this.#recorder.isAnythingRecorded || this.#recorder.isRecording) {
            return;
        }
        const max = this.#positionOuter.innerWidth();
        if (max === undefined || max <= 0) {
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();

        this.#isDragging = true;
        this.#dragPointerId = ev.pointerId;
        this.#dragStartX = ev.clientX;
        this.#dragStartLeftPx = (this.#cachedPercent / 100) * max;

        const posEl = this.#position[0];
        if (posEl && typeof posEl.setPointerCapture === 'function') {
            try {
                posEl.setPointerCapture(ev.pointerId);
            } catch {
                // Ignore synthetic events without an active pointer ID.
            }
        }

        this.#wasPlayingBeforeDrag = false;
        if (this.#recorder.isPlaying) {
            this.#wasPlayingBeforeDrag = true;
            this.#coordinator.pause();
        }
    }

    private onPositionPointerMove(ev: PointerEvent): void {
        if (!this.#isDragging || ev.pointerId !== this.#dragPointerId) {
            return;
        }
        const max = this.#positionOuter.innerWidth();
        if (max === undefined || max <= 0) {
            return;
        }
        const clampedLeft = Math.max(0, Math.min(max, this.#dragStartLeftPx + (ev.clientX - this.#dragStartX)));
        const ratio = clampedLeft / max;
        this.#setTimePercent(ratio * 100);
        // Defer MIDI CC replay until pointer release to avoid saturating MIDI ports at pointer rate.
        this.#coordinator.moveToPercent(ratio, false);
    }

    private onPositionPointerEnd(ev: PointerEvent): void {
        if (!this.#isDragging || ev.pointerId !== this.#dragPointerId) {
            return;
        }
        this.#isDragging = false;
        this.#dragPointerId = null;

        const posEl = this.#position[0];
        if (posEl && typeof posEl.releasePointerCapture === 'function') {
            try {
                posEl.releasePointerCapture(ev.pointerId);
            } catch {
                // Ignore if capture was already released.
            }
        }

        const max = this.#positionOuter.innerWidth();
        if (max !== undefined && max > 0) {
            const clampedLeft = Math.max(0, Math.min(max, this.#dragStartLeftPx + (ev.clientX - this.#dragStartX)));
            const ratio = clampedLeft / max;
            this.#coordinator.moveToPercent(ratio, true);
            this.#setTimePercent(ratio * 100, true);
        }

        if (this.#wasPlayingBeforeDrag) {
            this.#wasPlayingBeforeDrag = false;
            this.#coordinator.startPlayback();
        }
    }

    private directJump(ev: any): void {
        if (!this.#recorder.isAnythingRecorded || this.#recorder.isRecording) {
            return;
        }
        const max = this.#positionBar.innerWidth();
        if (max === undefined || max <= 0) {
            return;
        }

        const clickX = Math.max(0, Math.min(max, ev.offsetX));
        const sections = this.#recorder.sections;
        const totalTime = this.#recorder.lastEventTimestamp;

        if (totalTime > 0 && sections.length > 0) {
            const snapThreshold = 16; // 16px range
            let closestSectionTime: number | null = null;
            let minDistance = Infinity;

            for (const sectionTime of sections) {
                const sectionX = (sectionTime / totalTime) * max;
                const distance = Math.abs(clickX - sectionX);

                if (distance < minDistance) {
                    minDistance = distance;
                    closestSectionTime = sectionTime;
                }
            }

            if (closestSectionTime !== null && minDistance <= snapThreshold) {
                console.log("Snapping to section at " + closestSectionTime);
                this.#coordinator.moveToTime(closestSectionTime);
                return;
            }
        }

        console.log("jump to: " + clickX + " / " + max);
        this.#coordinator.moveToPercent(clickX / max);
    }
}
