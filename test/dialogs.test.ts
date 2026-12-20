// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfirmBox, DialogBase, MetronomeBox, MidiOutputBox, SaveAsBox } from '../src/dialogs.js';
import { MetronomeOptions } from '../src/metronome.js';
import { setupMvvDom } from './helpers/dom-setup.js';

describe('dialogs', () => {
    beforeEach(() => {
        setupMvvDom();
        vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    describe('DialogBase', () => {
        it('tracks open dialogs with isAnyOpen() and closes on backdrop click', () => {
            const box = new ConfirmBox();
            expect(DialogBase.isAnyOpen()).toBe(false);
            expect(box.isOpen).toBe(false);

            box.show('Hello?', vi.fn());
            expect(DialogBase.isAnyOpen()).toBe(true);
            expect(box.isOpen).toBe(true);

            // Clicking inside the container does not close
            const insideEl = document.getElementById('confirm_text')!;
            insideEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            expect(box.isOpen).toBe(true);

            // A drag that starts inside and ends on the backdrop does not close
            const dialogEl = document.getElementById('confirm_box')!;
            insideEl.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            dialogEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            expect(box.isOpen).toBe(true);

            // Pressing and releasing on the <dialog> backdrop closes it
            dialogEl.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            dialogEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            expect(box.isOpen).toBe(false);
            expect(DialogBase.isAnyOpen()).toBe(false);
        });
    });

    describe('SaveAsBox', () => {
        it('refuses to open when nothing is recorded', () => {
            const recorder = { isAnythingRecorded: false, download: vi.fn() };
            const box = new SaveAsBox(recorder, () => '2026-01-01-12-00-00');

            box.open();
            expect(box.isOpen).toBe(false);
            expect($('#status').text()).toBe('Nothing is recorded');
        });

        it('opens with timestamp filename, downloads with .mid extension, and handles Enter/Escape', () => {
            const recorder = { isAnythingRecorded: true, download: vi.fn() };
            const box = new SaveAsBox(recorder, () => '2026-01-01-12-00-00');

            box.open();
            expect(box.isOpen).toBe(true);
            expect($('#save_as_filename').val()).toBe('mvv-2026-01-01-12-00-00');

            // Pressing Enter triggers Save
            $('#save_as_filename').trigger($.Event('keydown', { code: 'Enter' }));
            expect(box.isOpen).toBe(false);
            expect(recorder.download).toHaveBeenCalledWith('mvv-2026-01-01-12-00-00.mid');
            expect($('#status').text()).toBe('Saved as mvv-2026-01-01-12-00-00.mid');

            // Empty/whitespace filename shows warning, keeps dialog open, and skips download (M5.5)
            box.open();
            $('#save_as_filename').val('   ');
            $('#save').trigger('click');
            expect(box.isOpen).toBe(true);
            expect(recorder.download).toHaveBeenCalledTimes(1);
            expect($('#status').text()).toBe('Empty filename');

            // Does not duplicate .mid.mid or .midi extension (M5.5)
            $('#save_as_filename').val('  my-song.mid  ');
            $('#save').trigger('click');
            expect(box.isOpen).toBe(false);
            expect(recorder.download).toHaveBeenLastCalledWith('my-song.mid');

            // Escape cancels and closes dialog
            box.open();
            expect(box.isOpen).toBe(true);
            $('#save').trigger($.Event('keydown', { code: 'Escape' }));
            expect(box.isOpen).toBe(false);
        });

        it('does not trigger OK when Enter is pressed on a focused button (R3)', () => {
            const recorder = { isAnythingRecorded: true, download: vi.fn() };
            const box = new SaveAsBox(recorder, () => '2026-01-01-12-00-00');

            box.open();
            expect(box.isOpen).toBe(true);
            $('#save_as_cancel').trigger($.Event('keydown', { code: 'Enter' }));
            expect(recorder.download).not.toHaveBeenCalled();
            expect(box.isOpen).toBe(true);
        });
    });

    describe('ConfirmBox', () => {
        it('invokes callback on OK/Enter and skips callback on Cancel/Escape', () => {
            const confirmBox = new ConfirmBox();
            const onOk = vi.fn();

            confirmBox.show('Discard recording?', onOk);
            expect($('#confirm_text').text()).toBe('Discard recording?');
            expect(confirmBox.isOpen).toBe(true);

            $('#confirm_box').trigger($.Event('keydown', { code: 'Enter' }));
            expect(confirmBox.isOpen).toBe(false);
            expect(onOk).toHaveBeenCalledTimes(1);

            const onCancelTest = vi.fn();
            confirmBox.show('Second confirm?', onCancelTest);
            expect(confirmBox.isOpen).toBe(true);
            $('#confirm_box').trigger($.Event('keydown', { code: 'Escape' }));
            expect(confirmBox.isOpen).toBe(false);
            expect(onCancelTest).not.toHaveBeenCalled();
        });
    });

    describe('MetronomeBox', () => {
        function defaultOpts(): MetronomeOptions {
            const opts = new MetronomeOptions();
            opts.bpm = 120;
            opts.beats = 4;
            opts.subBeats = 1;
            opts.automaticIncrease = false;
            opts.increaseAfterBars = 4;
            opts.increaseAfterSeconds = 0;
            opts.increaseBpm = 5;
            opts.increaseMaxBpm = 160;
            opts.automaticDecrease = false;
            opts.decreaseAfterBars = 0;
            opts.decreaseAfterSeconds = 30;
            opts.decreaseBpm = 5;
            opts.decreaseMinBpm = 80;
            return opts;
        }

        it('populates fields, manages auto-tempo disablement, validates inputs, and returns updated options', () => {
            const box = new MetronomeBox();
            const onOk = vi.fn();

            box.show(defaultOpts(), onOk);
            expect(box.isOpen).toBe(true);
            expect($('#metronome_bpm').val()).toBe('120');
            expect($('#increase_tempo_after').prop('disabled')).toBe(true);

            // Invalid non-numeric BPM prevents submission
            $('#metronome_bpm').val('abc');
            $('#metronome_ok').trigger('click');
            expect(onOk).not.toHaveBeenCalled();

            // Out-of-range BPM gets clamped to min or max and prevents immediate submission
            $('#metronome_bpm').val('5');
            $('#metronome_ok').trigger('click');
            expect($('#metronome_bpm').val()).toBe('10');
            expect(onOk).not.toHaveBeenCalled();

            $('#metronome_bpm').val('999');
            $('#metronome_ok').trigger('click');
            expect($('#metronome_bpm').val()).toBe('500');
            expect(onOk).not.toHaveBeenCalled();

            // Cross-field validation: increaseMaxBpm must be > bpm (M3.1)
            $('#metronome_bpm').val('150');
            $('#increase_tempo_enabled').prop('checked', true).trigger('change');
            $('#increase_tempo_max').val('150');
            $('#metronome_ok').trigger('click');
            expect(onOk).not.toHaveBeenCalled();
            expect($('#status').text()).toBe('Max BPM must be greater than initial BPM');

            // Cross-field validation: decreaseMinBpm must be < bpm (M3.1)
            $('#increase_tempo_max').val('180');
            $('#decrease_tempo_enabled').prop('checked', true).trigger('change');
            $('#decrease_tempo_min').val('150');
            $('#metronome_ok').trigger('click');
            expect(onOk).not.toHaveBeenCalled();
            expect($('#status').text()).toBe('Min BPM must be less than initial BPM');

            // Valid BPM + empty beats/subBeats use defaults (4 and 0), enable both auto-increase (seconds) and auto-decrease (bars)
            $('#metronome_bpm').val('132');
            $('#metronome_main_beats').val('');
            $('#metronome_sub_beats').val('');
            expect($('#increase_tempo_after').prop('disabled')).toBe(false);
            $('#increase_tempo_after').val('15');
            $('input[name="increase_tempo_unit"][value="seconds"]').prop('checked', true);
            $('#increase_tempo_bpm').val('8');
            $('#increase_tempo_max').val('180');

            expect($('#decrease_tempo_after').prop('disabled')).toBe(false);
            $('#decrease_tempo_after').val('2');
            $('input[name="decrease_tempo_unit"][value="bars"]').prop('checked', true);
            $('#decrease_tempo_bpm').val('4');
            $('#decrease_tempo_min').val('90');

            $('#metronome_ok').trigger('click');
            expect(onOk).toHaveBeenCalledTimes(1);
            const result: MetronomeOptions = onOk.mock.calls[0]![0];
            expect(result.bpm).toBe(132);
            expect(result.beats).toBe(4);
            expect(result.subBeats).toBe(0);
            expect(result.automaticIncrease).toBe(true);
            expect(result.increaseAfterSeconds).toBe(15);
            expect(result.increaseAfterBars).toBe(0);
            expect(result.increaseBpm).toBe(8);
            expect(result.increaseMaxBpm).toBe(180);
            expect(result.automaticDecrease).toBe(true);
            expect(result.decreaseAfterBars).toBe(2);
            expect(result.decreaseAfterSeconds).toBe(0);
            expect(result.decreaseBpm).toBe(4);
            expect(result.decreaseMinBpm).toBe(90);

            // Cancel button closes dialog without invoking callback
            const onCancel = vi.fn();
            box.show(defaultOpts(), onCancel);
            expect(box.isOpen).toBe(true);
            $('#metronome_cancel').trigger('click');
            expect(box.isOpen).toBe(false);
            expect(onCancel).not.toHaveBeenCalled();
        });

        it('clears focusedInput when disabling its fieldset (M3.3)', () => {
            const box = new MetronomeBox();
            const opts = defaultOpts();
            opts.automaticIncrease = true;
            box.show(opts, vi.fn());

            const maxEl = $('#increase_tempo_max')[0] as HTMLInputElement;
            $('#increase_tempo_max').trigger('focus');
            maxEl.setSelectionRange(maxEl.value.length, maxEl.value.length);

            // Disabling the fieldset clears focusedInput so keypad clicks do nothing
            $('#increase_tempo_enabled').prop('checked', false).trigger('change');
            $('#metronome_keypad .keypad_key').filter((_, el) => $(el).text() === '7').trigger('click');
            expect(maxEl.value).toBe('160');
        });

        it('keeps sensible UI defaults for fresh MetronomeOptions and ignores checkbox focus for keypad', () => {
            const box = new MetronomeBox();
            box.show(new MetronomeOptions(), vi.fn());

            expect($('#increase_tempo_after').val()).toBe('1');
            expect($('input[name="increase_tempo_unit"]:checked').val()).toBe('bars');
            expect($('#increase_tempo_bpm').val()).toBe('1');
            expect($('#increase_tempo_max').val()).toBe('120');
            expect($('#decrease_tempo_min').val()).toBe('60');

            // Focusing a checkbox does not overwrite focusedInput, so keypad still edits #metronome_bpm
            const bpmEl = $('#metronome_bpm')[0] as HTMLInputElement;
            $('#metronome_bpm').trigger('focus');
            bpmEl.setSelectionRange(bpmEl.value.length, bpmEl.value.length);
            $('#increase_tempo_enabled').trigger('focus');
            expect(() => {
                $('#metronome_keypad .keypad_key').filter((_, el) => $(el).text() === '5').trigger('click');
            }).not.toThrow();
            expect(bpmEl.value).toBe('1205');
        });

        it('supports keypad caret/selection insertion, adjustment keys, keyboard arrows, PageDown, and tap tempo', () => {
            let nowMs = 1000;
            const box = new MetronomeBox(() => nowMs);
            box.show(defaultOpts(), vi.fn());

            const bpmInput = $('#metronome_bpm');
            const inputEl = bpmInput[0] as HTMLInputElement;
            bpmInput.trigger('focus');

            // Select all -> pressing '9' replaces value with '9'
            inputEl.setSelectionRange(0, inputEl.value.length);
            $('#metronome_keypad .keypad_key').filter((_, el) => $(el).text() === '9').trigger('click');
            expect(inputEl.value).toBe('9');

            // Append '5' -> '95'
            $('#metronome_keypad .keypad_key').filter((_, el) => $(el).text() === '5').trigger('click');
            expect(inputEl.value).toBe('95');

            // Mid-string caret insertion: position 1 -> insert '2' -> '925'
            inputEl.setSelectionRange(1, 1);
            $('#metronome_keypad .keypad_key').filter((_, el) => $(el).text() === '2').trigger('click');
            expect(inputEl.value).toBe('925');
            expect(inputEl.selectionStart).toBe(2);

            // Backspace deletes character before caret -> '95'
            $('#metronome_keypad .keypad_key').filter((_, el) => $(el).text() === 'BS').trigger('click');
            expect(inputEl.value).toBe('95');

            // Backspace at end -> '9'
            inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length);
            $('#metronome_keypad .keypad_key').filter((_, el) => $(el).text() === 'BS').trigger('click');
            expect(inputEl.value).toBe('9');

            // Adjustment key +10 -> 19
            $('#metronome_adj_keys .adj_key[adj="10"]').trigger('click');
            expect(inputEl.value).toBe('19');

            // Factor key 200% -> 38
            $('#metronome_adj_keys .adj_key[factor="2"]').trigger('click');
            expect(inputEl.value).toBe('38');

            // Keyboard ArrowUp / PageUp / ArrowDown / PageDown
            bpmInput.trigger($.Event('keydown', { code: 'ArrowUp' }));
            expect(bpmInput.val()).toBe('39');
            bpmInput.trigger($.Event('keydown', { code: 'PageUp' }));
            expect(bpmInput.val()).toBe('49');
            bpmInput.trigger($.Event('keydown', { code: 'ArrowDown' }));
            expect(bpmInput.val()).toBe('48');
            bpmInput.trigger($.Event('keydown', { code: 'PageDown' }));
            expect(bpmInput.val()).toBe('38');

            // Tap tempo: 500ms apart -> 120 BPM
            $('#metronome_tap').trigger('click');
            nowMs = 1500;
            $('#metronome_tap').trigger('click');
            expect(bpmInput.val()).toBe('120');

            // Debounce (<50ms) does not alter BPM
            nowMs = 1520;
            $('#metronome_tap').trigger('click');
            expect(bpmInput.val()).toBe('120');

            // Closing dialog resets tap history so next tap alone does not change BPM
            $('#metronome_cancel').trigger('click');
            expect(box.isOpen).toBe(false);
            box.show(defaultOpts(), vi.fn());
            nowMs = 2000;
            $('#metronome_tap').trigger('click');
            expect(bpmInput.val()).toBe('120');
        });
    });

    describe('MidiOutputBox', () => {
        it('populates device options, pre-selects active device, and saves selection on OK', () => {
            const devA = { name: 'Piano A' } as WebMidi.MIDIOutput;
            const devB = { name: 'Synth B' } as WebMidi.MIDIOutput;

            const selector = {
                getDevices: () => [devA, devB],
                selectDevice: vi.fn(),
            };
            const outputManager = {
                getMidiOut: () => devB,
            };

            const box = new MidiOutputBox(selector, outputManager);
            box.open();

            expect(box.isOpen).toBe(true);
            const options = $('#midi_output_select option');
            expect(options).toHaveLength(2);
            expect($('#midi_output_select').val()).toBe('Synth B');

            $('#midi_output_select').val('Piano A');
            $('#midi_output_ok').trigger('click');
            expect(selector.selectDevice).toHaveBeenCalledWith('Piano A');
            expect(box.isOpen).toBe(false);
        });
    });
});
