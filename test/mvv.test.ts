// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { bindDomEvents, initWebMidi, loadMidiFile, setupMidiAccess } from '../src/app-wiring.js';
import { SmfWriter } from '../src/smf.js';
import { installMockCanvasContexts, setupMvvDom } from './helpers/dom-setup.js';

describe('app-wiring', () => {
    const originalRequestMIDIAccess = (navigator as any).requestMIDIAccess;

    beforeEach(() => {
        setupMvvDom();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        $(window).off();
        $(document).off();
        $('body').off();
    });

    afterEach(() => {
        $(window).off();
        $(document).off();
        $('body').off();
        (navigator as any).requestMIDIAccess = originalRequestMIDIAccess;
        vi.useRealTimers();
    });

    describe('setupMidiAccess and initWebMidi', () => {
        it('binds connected inputs, clears disconnected inputs, and passes outputs to selector', async () => {
            const onMidiMessage = vi.fn();
            const setDevices = vi.fn();

            const connectedInput: any = { name: 'Piano In', state: 'connected', onmidimessage: null };
            const disconnectedInput: any = { name: 'Old In', state: 'disconnected', onmidimessage: vi.fn() };
            const outputA: any = { name: 'Synth Out', state: 'connected' };

            const midiAccess: any = {
                inputs: new Map([['1', connectedInput], ['2', disconnectedInput]]),
                outputs: new Map([['o1', outputA]]),
                onstatechange: null,
            };

            setupMidiAccess(midiAccess, { onMidiMessage }, { setDevices });
            expect(disconnectedInput.onmidimessage).toBeNull();
            expect(typeof connectedInput.onmidimessage).toBe('function');
            expect(setDevices).toHaveBeenCalledWith([outputA]);

            // Incoming WebMIDI event forwards to coordinator
            connectedInput.onmidimessage({
                timeStamp: 123,
                data: new Uint8Array([0x90, 60, 100]),
                currentTarget: connectedInput,
            });
            expect(onMidiMessage).toHaveBeenCalledTimes(1);
            expect(onMidiMessage.mock.calls[0]![0].data1).toBe(60);

            // initWebMidi wires onstatechange for hot-plug refresh
            (navigator as any).requestMIDIAccess = vi.fn().mockResolvedValue(midiAccess);
            const notifyError = vi.fn();
            await initWebMidi({ onMidiMessage }, { setDevices }, notifyError);
            expect(notifyError).not.toHaveBeenCalled();

            setDevices.mockClear();
            midiAccess.onstatechange({ port: { name: 'Synth Out', state: 'connected' } });
            expect(setDevices).toHaveBeenCalledTimes(1);
        });

        it('notifies user when WebMIDI is unavailable or denied', async () => {
            const notifyError = vi.fn();
            delete (navigator as any).requestMIDIAccess;
            await initWebMidi({ onMidiMessage: vi.fn() }, { setDevices: vi.fn() }, notifyError);
            expect(notifyError).toHaveBeenCalledWith(expect.stringContaining("doesn't support WebMIDI"));

            notifyError.mockClear();
            (navigator as any).requestMIDIAccess = vi.fn().mockRejectedValue(new Error('denied'));
            await initWebMidi({ onMidiMessage: vi.fn() }, { setDevices: vi.fn() }, notifyError);
            expect(notifyError).toHaveBeenCalledWith('Could not access your MIDI devices.');
        });
    });

    describe('loadMidiFile', () => {
        it('loads valid SMF files and reports errors for corrupt files', async () => {
            const wr = new SmfWriter();
            wr.writeMessage(0, [0x90, 60, 100]);
            wr.writeMessage(200, [0x80, 60, 0]);
            const file = new File([wr.getBytes()], 'song.mid', { type: 'audio/mid' });

            const coordinator = { reset: vi.fn(), updateUi: vi.fn() };
            const recorder = { setEvents: vi.fn() };

            await loadMidiFile(file, coordinator, recorder);
            expect(coordinator.reset).toHaveBeenCalledTimes(1);
            expect(recorder.setEvents).toHaveBeenCalledTimes(1);
            expect(coordinator.updateUi).toHaveBeenCalledTimes(1);

            // Corrupt file reports status message without throwing and does NOT call coordinator.reset() (M5.2)
            coordinator.reset.mockClear();
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const badFile = new File([new Uint8Array([1, 2, 3])], 'broken.mid');
            await loadMidiFile(badFile, coordinator, recorder);
            expect($('#status').text()).toContain('Failed loading from broken.mid');
            expect(coordinator.reset).not.toHaveBeenCalled();
        });

        it('ignores stale concurrent loadMidiFile completions via generation counter (M5.2)', async () => {
            const wr1 = new SmfWriter();
            wr1.writeMessage(0, [0x90, 60, 100]);
            const wr2 = new SmfWriter();
            wr2.writeMessage(0, [0x90, 72, 100]);
            const file1 = new File([wr1.getBytes()], 'first.mid');
            const file2 = new File([wr2.getBytes()], 'second.mid');

            let resolveFirst!: (buf: ArrayBuffer) => void;
            vi.spyOn(file1, 'arrayBuffer').mockImplementationOnce(
                () => new Promise<ArrayBuffer>((res) => { resolveFirst = res; })
            );

            const coordinator = { reset: vi.fn(), updateUi: vi.fn() };
            const recorder = { setEvents: vi.fn() };

            const p1 = loadMidiFile(file1, coordinator, recorder);
            const p2 = loadMidiFile(file2, coordinator, recorder);
            await p2;
            expect(recorder.setEvents).toHaveBeenCalledTimes(1);

            resolveFirst(wr1.getBytes().buffer as ArrayBuffer);
            await p1;
            // Stale first load must NOT overwrite the second load
            expect(recorder.setEvents).toHaveBeenCalledTimes(1);
        });
    });

    describe('bindDomEvents', () => {
        it('wires load focus, low-perf mask, beforeunload dirty guard, pagehide, pageshow, resize, file reset, drop, and clicks', () => {
            vi.useFakeTimers();
            const coordinator = {
                onMidiMessage: vi.fn(),
                onKeyDown: vi.fn(),
                reset: vi.fn(),
                updateUi: vi.fn(),
                withOverwriteConfirm: vi.fn((_msg: string, cb: () => void) => cb()),
                extendWakelock: vi.fn(),
                toggleFullScreen: vi.fn(),
                toggleHelpScreen: vi.fn(),
                close: vi.fn(),
                reopen: vi.fn(),
                onResize: vi.fn(),
            };
            const recorder = { isDirty: false, setEvents: vi.fn() };
            const openUrl = vi.fn();

            bindDomEvents({
                coordinator,
                recorder,
                runtimeConfig: { lowPerfMode: true, scale: 1, scaleFromUrl: false, playbackResolutionMs: 16.6 },
                openUrl,
            });

            // Load focuses body (requiring tabindex="-1" on <body>) and enables low-perf mask
            $(window).trigger('load');
            expect(document.activeElement).toBe(document.body);
            expect($('#bottom_mask').css('display')).toBe('none');
            expect($('#bottom_mask_opaque').css('display')).toBe('block');

            // beforeunload only prevents unload when recording is dirty
            const cleanOrig: any = { preventDefault: vi.fn(), returnValue: undefined };
            const cleanEv = $.Event('beforeunload', { originalEvent: cleanOrig });
            $(window).trigger(cleanEv);
            expect(cleanEv.isDefaultPrevented()).toBe(false);

            recorder.isDirty = true;
            const dirtyOrig: any = { preventDefault: vi.fn(), returnValue: undefined };
            const dirtyEv = $.Event('beforeunload', { originalEvent: dirtyOrig });
            $(window).trigger(dirtyEv);
            expect(dirtyEv.isDefaultPrevented()).toBe(true);
            expect(dirtyOrig.preventDefault).toHaveBeenCalledTimes(1);
            expect(dirtyOrig.returnValue).toBe('');

            // pagehide closes coordinator; pageshow (persisted: true) reopens it (R5)
            $(window).trigger('pagehide');
            expect(coordinator.close).toHaveBeenCalledTimes(1);
            $(window).trigger($.Event('pageshow', { originalEvent: { persisted: true } }));
            expect(coordinator.reopen).toHaveBeenCalledTimes(1);

            // resize events are debounced into one coordinator.onResize() with the current scale
            $(window).trigger('resize');
            $(window).trigger('resize');
            expect(coordinator.onResize).not.toHaveBeenCalled();
            vi.advanceTimersByTime(150);
            expect(coordinator.onResize).toHaveBeenCalledTimes(1);
            expect(coordinator.onResize).toHaveBeenCalledWith(expect.any(Number));

            // #open_file change clears input.value so re-selecting the same file works (M5.1)
            const fileInput = document.getElementById('open_file') as HTMLInputElement;
            Object.defineProperty(fileInput, 'value', { writable: true, configurable: true, value: 'C:\\fake\\song.mid' });
            $('#open_file').trigger('change');
            expect(fileInput.value).toBe('');

            // Non-file drop is ignored safely
            const emptyDrop = $.Event('drop', {
                originalEvent: { preventDefault: vi.fn(), dataTransfer: { files: [] } },
            });
            $('body').trigger(emptyDrop);
            expect(coordinator.withOverwriteConfirm).not.toHaveBeenCalled();

            // Click handlers (openUrl includes noopener,noreferrer per M6.3)
            $('#fullscreen').trigger('click');
            $('#source').trigger('click');
            $('#help_close').trigger('click');
            expect(coordinator.toggleFullScreen).toHaveBeenCalledTimes(1);
            expect(openUrl).toHaveBeenCalledWith('https://github.com/omakoto/mvv', 'source', 'noopener,noreferrer');
            expect(coordinator.toggleHelpScreen).toHaveBeenCalledTimes(1);

            // Mousemove shows cursor then hides after 3s
            $('body').trigger('mousemove');
            expect($('body').css('cursor')).toBe('default');
            expect(coordinator.extendWakelock).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(3000);
            expect($('body').css('cursor')).toBe('none');
        });
    });

    describe('mvv composition root (T2)', () => {
        it('imports src/mvv.ts cleanly and wires core exports', async () => {
            installMockCanvasContexts();
            vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
            (navigator as any).requestMIDIAccess = vi.fn().mockResolvedValue({
                inputs: new Map(),
                outputs: new Map(),
                onstatechange: null,
            });
            const mvv = await import('../src/mvv.js');
            expect(mvv.coordinator).toBeDefined();
            expect(mvv.renderer).toBeDefined();
            expect(mvv.recorder).toBeDefined();
            expect(mvv.controls).toBeDefined();
            mvv.coordinator.close();
        });
    });
});
