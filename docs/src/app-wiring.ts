/**
 * @file app-wiring.ts
 * @description Testable helpers for WebMIDI device setup, MIDI file loading,
 * and top-level browser DOM/window event wiring.
 */

'use strict';

import { RuntimeConfig } from './config.js';
import { MidiEvent, loadMidi } from './smf.js';
import { debug, info } from './util.js';

export interface MidiWiringCoordinator {
    onMidiMessage(ev: MidiEvent): void;
    onKeyDown(ev: KeyboardEvent): void;
    reset(): void;
    updateUi(): void;
    withOverwriteConfirm(message: string, callback: () => void): void;
    extendWakelock(): Promise<void> | void;
    toggleFullScreen(): void;
    toggleHelpScreen(): void;
    close(): void;
}

export interface MidiWiringRecorder {
    readonly isDirty: boolean;
    setEvents(events: Array<MidiEvent>): void;
}

export interface MidiWiringSelector {
    setDevices(outputs: WebMidi.MIDIOutput[]): void;
}

export function setupMidiAccess(
    midiAccess: WebMidi.MIDIAccess,
    coordinator: Pick<MidiWiringCoordinator, 'onMidiMessage'>,
    selector: MidiWiringSelector
): void {
    console.log("onMIDISuccess: looking for MIDI devices...");

    for (const input of midiAccess.inputs.values()) {
        if (input.state === 'disconnected') {
            input.onmidimessage = null;
            continue;
        }
        console.log("Discovered input device: " + input.name, input);
        input.onmidimessage = (ev) => {
            coordinator.onMidiMessage(MidiEvent.fromNativeEvent(ev));
        };
    }

    const outputs = Array.from(midiAccess.outputs.values());
    for (const output of outputs) {
        console.log("Discovered output device: " + output.name, output);
    }
    selector.setDevices(outputs);
}

export function initWebMidi(
    coordinator: Pick<MidiWiringCoordinator, 'onMidiMessage'>,
    selector: MidiWiringSelector,
    notifyError: (message: string) => void = (msg) => alert(msg)
): Promise<void> {
    if (!navigator.requestMIDIAccess) {
        notifyError("Your browser doesn't support WebMIDI. (Try Chrome instead.)");
        return Promise.resolve();
    }

    return navigator.requestMIDIAccess().then((midiAccess) => {
        setupMidiAccess(midiAccess, coordinator, selector);

        midiAccess.onstatechange = (event) => {
            console.log("MIDI device state changed: ", event.port.name, event.port.state);
            if (event.port.type === 'input' && event.port.state === 'disconnected') {
                (event.port as WebMidi.MIDIInput).onmidimessage = null;
            }
            setupMidiAccess(midiAccess, coordinator, selector);
        };
    }, () => {
        notifyError('Could not access your MIDI devices.');
    });
}

let midiLoadGeneration = 0;

export function loadMidiFile(
    file: File,
    coordinator: Pick<MidiWiringCoordinator, 'reset' | 'updateUi'>,
    recorder: Pick<MidiWiringRecorder, 'setEvents'>
): Promise<void> {
    const generation = ++midiLoadGeneration;
    info("Loading from: " + file.name);
    console.log("Loading from: ", file);
    return loadMidi(file).then((events) => {
        if (generation !== midiLoadGeneration) {
            return; // Discard stale completion if another load started meanwhile.
        }
        debug("File loaded", events);
        coordinator.reset();
        recorder.setEvents(events);
        coordinator.updateUi();
    }).catch((error) => {
        if (generation !== midiLoadGeneration) {
            return;
        }
        info("Failed loading from " + file.name + ": " + error);
        console.log(error);
    });
}

export interface BindDomEventsOptions {
    coordinator: MidiWiringCoordinator;
    recorder: MidiWiringRecorder;
    runtimeConfig: RuntimeConfig;
    renderer?: { resize(): void };
    openUrl?: (url: string, target: string) => void;
}

export function bindDomEvents(options: BindDomEventsOptions): void {
    const { coordinator, recorder, runtimeConfig, renderer } = options;
    const openUrl = options.openUrl ?? ((url, target) => window.open(url, target, 'noopener,noreferrer'));
    const ebody = $('body');

    $(window).on('keydown', (ev) => coordinator.onKeyDown(ev.originalEvent as KeyboardEvent));

    if (renderer) {
        $(window).on('resize', () => renderer.resize());
    }

    ebody.on("dragover", function(ev) {
        ev.preventDefault();
    });

    let clearCursorTimeout: ReturnType<typeof setTimeout> | null = null;
    let cursorHidden = false;
    let lastMouseMoveMs = -Infinity;

    ebody.on("mousemove", function(_ev) {
        const now = Date.now();
        if (!cursorHidden && (now - lastMouseMoveMs) < 250) {
            return;
        }
        lastMouseMoveMs = now;
        if (clearCursorTimeout !== null) {
            clearTimeout(clearCursorTimeout);
        }
        if (cursorHidden || ebody.css('cursor') !== 'default') {
            ebody.css('cursor', 'default');
            cursorHidden = false;
        }
        clearCursorTimeout = setTimeout(() => {
            ebody.css('cursor', 'none');
            cursorHidden = true;
            clearCursorTimeout = null;
        }, 3000);

        coordinator.extendWakelock();
    });

    ebody.on("drop", function(ev) {
        ev.preventDefault();
        const oev = ev.originalEvent as DragEvent;
        const file = oev.dataTransfer?.files[0];
        if (!file) {
            return;
        }
        console.log("File dropped", file, oev.dataTransfer);
        coordinator.withOverwriteConfirm("Uploading a MIDI file.", () => {
            loadMidiFile(file, coordinator, recorder);
        });
    });

    $("#open_file").on("change", (ev) => {
        const input = ev.target as HTMLInputElement;
        const file = input.files?.[0];
        // Reset input value so selecting the same file again still triggers 'change'.
        input.value = '';
        if (!file) {
            return; // canceled
        }
        console.log("File selected", ev);
        loadMidiFile(file, coordinator, recorder);
    });

    $('#fullscreen').on('click', (_ev) => {
        coordinator.toggleFullScreen();
    });
    $('#source').on('click', (_ev) => {
        openUrl("https://github.com/omakoto/mvv", "source");
    });

    $('#help_close, #help_overlay').on('click', (_ev) => {
        coordinator.toggleHelpScreen();
    });

    $(document).on('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            coordinator.extendWakelock();
        }
    });

    $(window).on('beforeunload', (ev) => {
        if (!recorder.isDirty) {
            return;
        }
        ev.preventDefault();
        const orig = ev.originalEvent as BeforeUnloadEvent | undefined;
        if (orig) {
            orig.returnValue = '';
        }
        return '';
    });

    $(window).on('load', () => {
        $('body').trigger('focus');

        if (runtimeConfig.lowPerfMode) {
            $('#bottom_mask').css('display', 'none');
            $('#bottom_mask_opaque').css('display', 'block');
        }
    });

    $(window).on('pagehide', () => {
        coordinator.close();
    });
}
