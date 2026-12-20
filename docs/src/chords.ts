/**
 * @file chords.ts
 * @description Provides chord detection and note name formatting utilities using both
 * a lightweight fallback dictionary and the Tonal.js library for advanced analysis.
 */

'use strict';

// Tonal.js is loaded as a global script in the browser.
declare const Tonal: any;

const NOTE_NAMES_SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_NAMES_FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/**
 * Converts a MIDI note number (0-11) to its pitch class name.
 */
function getNoteName(note: number, sharp: boolean): string {
    const normalized = ((note % 12) + 12) % 12;
    return (sharp ? NOTE_NAMES_SHARPS : NOTE_NAMES_FLATS)[normalized]!;
}

/**
 * Converts a MIDI note number to its common English name with its octave.
 * @param note The MIDI note number (0-127).
 * @param sharp Whether to use sharp notation.
 * @returns The note name string (e.g., "C4") or empty string if invalid.
 */
function getNoteFullName(note: number, sharp: boolean): string {
    if (note < 0 || note >= 128) {
        return "";
    }
    const octave = Math.floor(note / 12) - 1;
    return getNoteName(note, sharp) + octave;
}

// Chord definitions split into groups for prioritized fallback detection
const CHORD_DEFINITIONS_PRIMARY: Record<string, number[]> = {
    'M': [0, 4, 7],         // Major
    'm': [0, 3, 7],         // Minor
    'dim': [0, 3, 6],       // Diminished
    'aug': [0, 4, 8],       // Augmented
    '7': [0, 4, 7, 10],     // Dominant 7th
    'M7': [0, 4, 7, 11],    // Major 7th
    'm7': [0, 3, 7, 10],    // Minor 7th
    'dim7': [0, 3, 6, 9],   // Diminished 7th
    'm7b5': [0, 3, 6, 10],  // Half-diminished 7th (Minor 7th flat 5)
};

const CHORD_DEFINITIONS_SECONDARY: Record<string, number[]> = {
    '7(omit3rd)': [0, 7, 10],   // Dominant 7th (no 3rd)
    'M7(omit3rd)': [0, 7, 11],  // Major 7th (no 3rd)
    'dim7(omit3rd)': [0, 6, 9],  // Diminished 7th (no 3rd)
    '7(omit5th)': [0, 4, 10],    // Dominant 7th (no 5th)
    'M7(omit5th)': [0, 4, 11],    // Major 7th (no 5th)
    'dim7(omit5th)': [0, 3, 9],   // Diminished 7th (no 5th)
};

const CHORD_DEFINITIONS_SUS: Record<string, number[]> = {
    'sus4': [0, 5, 7],      // Sustained 4th
    'sus2': [0, 2, 7],      // Sustained 2nd
};

const CHORD_DEFINITIONS_DYADS: Record<string, number[]> = {
    'm3': [0, 3],           // Minor 3rd interval
    'M3': [0, 4],           // Major 3rd interval
    'P5': [0, 7],           // Perfect 5th (Power chord)
};

const ALL_CHORDS = [
    CHORD_DEFINITIONS_PRIMARY,
    CHORD_DEFINITIONS_SECONDARY,
    CHORD_DEFINITIONS_SUS,
    CHORD_DEFINITIONS_DYADS
];

/**
 * Generates all combinations of a given size from an array.
 * @param array The source array.
 * @param size The size of each combination.
 * @returns An array of arrays, where each inner array is a combination.
 */
function getCombinations<T>(array: T[], size: number): T[][] {
    if (size > array.length || size <= 0) {
        return [];
    }
    if (size === array.length) {
        return [array];
    }
    if (size === 1) {
        return array.map(item => [item]);
    }

    const combinations: T[][] = [];
    for (let i = 0; i < array.length - size + 1; i++) {
        const head = array.slice(i, i + 1);
        const tailCombinations = getCombinations(array.slice(i + 1), size - 1);
        for (const tail of tailCombinations) {
            combinations.push(head.concat(tail));
        }
    }
    return combinations;
}

/**
 * Checks a combination of notes against a dictionary of chord definitions.
 * Handles inversions by rotating the root note of the pitch classes.
 */
function findChordInDictionary(
    pitchClasses: number[],
    definitions: Record<string, number[]>,
    sharp: boolean
): string | null {
    if (pitchClasses.length < 2) {
        return null;
    }
    
    // Try each note as a potential root to handle inversions
    for (let i = 0; i < pitchClasses.length; i++) {
        const root = pitchClasses[i]!;
        const intervals = pitchClasses
            .map(pc => (pc - root + 12) % 12)
            .sort((a, b) => a - b);
        
        for (const chordType in definitions) {
            const definedIntervals = definitions[chordType]!;
            if (
                definedIntervals.length === intervals.length &&
                definedIntervals.every((val, index) => val === intervals[index])
            ) {
                return getNoteName(root, sharp) + chordType;
            }
        }
    }
    return null;
}

/**
 * Analyzes an array of MIDI notes using the lightweight fallback dictionaries.
 */
function analyzeChordFallback(notes: number[], sharp: boolean): string | null {
    if (notes.length < 2) {
        return null;
    }

    // Preserve pitch-class order from the lowest bass MIDI note upward so root-position
    // interpretations (e.g. Am7 with bass A vs C6 with bass C) are preferred.
    const sortedNotes = [...notes].sort((a, b) => a - b);
    const pitchClasses: number[] = [];
    for (const note of sortedNotes) {
        const pc = ((note % 12) + 12) % 12;
        if (!pitchClasses.includes(pc)) {
            pitchClasses.push(pc);
        }
    }
    if (pitchClasses.length < 2) {
        return null;
    }

    // Performance guardrail: avoid combinatorial explosion with overly complex clusters
    if (pitchClasses.length > 7) {
        return null;
    }
    
    for (const chords of ALL_CHORDS) {
        for (let size = pitchClasses.length; size >= 2; size--) {
            const combinations = getCombinations(pitchClasses, size);
            for (const combo of combinations) {
                const chord = findChordInDictionary(combo, chords, sharp);
                if (chord) {
                    return chord;
                }
            }
        }
    }

    return null;
}

/**
 * Analyzes an array of MIDI notes to identify possible chords using the Tonal.js library.
 */
function analyzeChordTonalInner(notes: number[], sharp: boolean, assumePerfectFifth: boolean): string[] {
    if (notes.length < 2) {
        return [];
    }
    
    // Create a sorted copy of the notes to avoid mutating the original array
    const sortedNotes = [...notes].sort((a, b) => a - b);
    const noteNames = sortedNotes.map(pc => Tonal.Midi.midiToNoteName(pc, { sharps: sharp }));

    const chords = Tonal.Chord.detect(noteNames, { assumePerfectFifth });
    return chords || [];
}

function analyzeChordTonal(notes: number[], sharp: boolean): string[] {
    return analyzeChordTonalInner(notes, sharp, true);
}

/**
 * Analyzes an array of MIDI notes and returns identified chord names.
 * Uses Tonal.js if available, falling back to the local dictionaries if Tonal.js fails or is not loaded.
 * @param notes An array of MIDI note numbers.
 * @param sharp Whether to use sharp notation.
 * @returns An array of recognized chord strings.
 */
function analyzeChord(notes: number[], sharp: boolean): string[] {
    // Attempt Tonal.js analysis if loaded
    if (typeof Tonal !== "undefined" && Tonal.Chord && Tonal.Chord.detect) {
        try {
            const tonalChords = analyzeChordTonal(notes, sharp);
            if (tonalChords.length > 0) {
                return tonalChords;
            }
        } catch (e) {
            console.warn("Tonal.js analysis failed, falling back to local dictionary:", e);
        }
    }
    
    // Fall back to local dictionary analysis
    const fallbackChord = analyzeChordFallback(notes, sharp);
    return fallbackChord ? [fallbackChord] : [];
}

export {
    getNoteName,
    getNoteFullName,
    getCombinations,
    findChordInDictionary,
    analyzeChordFallback,
    analyzeChordTonal,
    analyzeChordTonalInner,
    analyzeChord,
};
