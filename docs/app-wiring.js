/**
 * @file app-wiring.ts
 * @description Testable helpers for WebMIDI device setup, MIDI file loading,
 * and top-level browser DOM/window event wiring.
 */
'use strict';
import { getCurrentScale } from './config.js';
import { MidiEvent, loadMidi } from './smf.js';
import { debug, info } from './util.js';
export function setupMidiAccess(midiAccess, coordinator, selector) {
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
export function initWebMidi(coordinator, selector, notifyError = (msg) => alert(msg)) {
    if (!navigator.requestMIDIAccess) {
        notifyError("Your browser doesn't support WebMIDI. (Try Chrome instead.)");
        return Promise.resolve();
    }
    return navigator.requestMIDIAccess().then((midiAccess) => {
        setupMidiAccess(midiAccess, coordinator, selector);
        midiAccess.onstatechange = (event) => {
            console.log("MIDI device state changed: ", event.port.name, event.port.state);
            if (event.port.type === 'input' && event.port.state === 'disconnected') {
                event.port.onmidimessage = null;
            }
            setupMidiAccess(midiAccess, coordinator, selector);
        };
    }, () => {
        notifyError('Could not access your MIDI devices.');
    });
}
let midiLoadGeneration = 0;
export function loadMidiFile(file, coordinator, recorder) {
    const generation = ++midiLoadGeneration;
    info("Loading from: " + file.name);
    console.log("Loading from: ", file);
    return loadMidi(file).then((events) => {
        if (generation !== midiLoadGeneration) {
            return;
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
export function bindDomEvents(options) {
    const { coordinator, recorder, runtimeConfig } = options;
    const openUrl = options.openUrl ?? ((url, target, features) => window.open(url, target, features));
    const ebody = $('body');
    $(window).on('keydown', (ev) => coordinator.onKeyDown(ev.originalEvent));
    ebody.on("dragover", function (ev) {
        ev.preventDefault();
    });
    let clearCursorTimeout = null;
    let cursorVisible = false;
    let lastMouseWakelockMs = -Infinity;
    const MOUSE_WAKELOCK_THROTTLE_MS = 30_000;
    ebody.on("mousemove", function (_ev) {
        if (!cursorVisible) {
            ebody.css('cursor', 'default');
            cursorVisible = true;
        }
        if (clearCursorTimeout !== null) {
            clearTimeout(clearCursorTimeout);
        }
        clearCursorTimeout = setTimeout(() => {
            ebody.css('cursor', 'none');
            cursorVisible = false;
            clearCursorTimeout = null;
        }, 3000);
        const now = performance.now();
        if (now - lastMouseWakelockMs >= MOUSE_WAKELOCK_THROTTLE_MS) {
            lastMouseWakelockMs = now;
            coordinator.extendWakelock();
        }
    });
    ebody.on("drop", function (ev) {
        ev.preventDefault();
        const oev = ev.originalEvent;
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
        const input = ev.target;
        const file = input.files?.[0];
        // Reset value so selecting the same file again still fires the change event.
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
        openUrl("https://github.com/omakoto/mvv", "source", "noopener,noreferrer");
    });
    $('#help_close, #help_overlay').on('click', (_ev) => {
        coordinator.toggleHelpScreen();
    });
    $(document).on('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            if (!coordinator.isActive || coordinator.isActive()) {
                coordinator.extendWakelock();
            }
        }
    });
    // Resizing reallocates every canvas, so wait until the window stops changing size.
    // Browser zoom and moving to another monitor also fire 'resize' and may change
    // devicePixelRatio, which is why the scale is re-read here.
    const RESIZE_DEBOUNCE_MS = 150;
    let resizeTimer = null;
    $(window).on('resize', () => {
        if (resizeTimer !== null) {
            clearTimeout(resizeTimer);
        }
        resizeTimer = setTimeout(() => {
            resizeTimer = null;
            coordinator.onResize?.(getCurrentScale(runtimeConfig, window.devicePixelRatio));
        }, RESIZE_DEBOUNCE_MS);
    });
    $(window).on('beforeunload', (ev) => {
        if (!recorder.isDirty) {
            return;
        }
        ev.preventDefault();
        const orig = ev.originalEvent;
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
    $(window).on('pageshow', (ev) => {
        const orig = ev.originalEvent;
        if (orig?.persisted) {
            coordinator.reopen?.();
        }
    });
}
//# sourceMappingURL=app-wiring.js.map