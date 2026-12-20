/**
 * @file config.ts
 * @description Centralizes application constants, runtime URL parameter parsing,
 * and speed/scaling calculation helpers.
 */

'use strict';

export const MAX_FPS = 120;
export const LOW_PERF_MAX_FPS = 60;

/**
 * Minimum time between drawn frames for a frame-rate cap.
 *
 * requestAnimationFrame timestamps jitter by a millisecond or so, so a strict
 * "1000 / maxFps" threshold would randomly skip frames on a display whose refresh rate
 * equals the cap (e.g. drop to 60 FPS on a 120 Hz display). The 0.8 factor lets every
 * vsync through on displays at or slightly above the cap, while faster displays
 * (e.g. 240 Hz) still draw only every other vsync.
 */
export function getMinFrameIntervalMs(maxFps: number): number {
    return (1000 / maxFps) * 0.8;
}

export const NOTES_COUNT = 128;

export const NOTE_NAME_FRAME_THRESHOLD = 120;
export const NOTE_NAME_FORCE_DRAW_AGE_THRESHOLD = 20;

export const ALPHA_DECAY_SEC = 0.3;

export const WAKE_LOCK_MILLIS = 5 * 60 * 1000; // 5 minutes

export const BAR_RATIO = 0.15; // Bar : Roll height

// Always recording capacity.
export const ALWAYS_RECORD_SECONDS = 60 * 20;
export const ALWAYS_RECORD_MAX_EVENTS = ALWAYS_RECORD_SECONDS * 100;

// If a note is released within this many ticks, force its visibility on the UI
// to ensure short triggers (e.g. drum pads) are still drawn.
export const SHORTEST_NOTE_LENGTH = 1;

export const ROLL_SCROLL_SPEED_COUNT = 4;

export const PLAY_SPEEDS: readonly number[] = [0.125, 0.25, 0.5, 1, 2, 4, 8];
export const DEFAULT_PLAY_SPEED_INDEX = 3;

export interface RuntimeConfig {
    lowPerfMode: boolean;
    scale: number;
    /** True when ?scale= was given, so the scale must not follow devicePixelRatio changes. */
    scaleFromUrl: boolean;
    playbackResolutionMs: number;
}

/** Converts a devicePixelRatio (or ?scale= value) to a safe rendering scale. */
export function clampScale(value: number): number {
    const safe = Number.isFinite(value) && value > 0 ? value : 1;
    return Math.min(4, Math.max(0.25, safe));
}

/**
 * Returns the rendering scale to use now: the ?scale= value if given, otherwise the current
 * devicePixelRatio, which changes with browser zoom or when moving to another monitor.
 */
export function getCurrentScale(config: RuntimeConfig, devicePixelRatio: number): number {
    return config.scaleFromUrl ? config.scale : clampScale(devicePixelRatio);
}

export function int(v: number): number {
    return Math.floor(v);
}

export function scaleValue(v: number, scale: number): number {
    return int(v * scale);
}

export function readRuntimeConfig(search: string, devicePixelRatio: number): RuntimeConfig {
    const params = new URLSearchParams(search);

    const lpRaw = params.get("lp");
    const lpParsed = lpRaw !== null ? parseInt(lpRaw, 10) : NaN;
    const lowPerfMode = lpRaw !== null && (lpRaw.toLowerCase() === "true" || (!Number.isNaN(lpParsed) && lpParsed !== 0));

    const scaleRaw = params.get("scale");
    const scaleArg = scaleRaw !== null ? parseFloat(scaleRaw) : NaN;
    const scaleFromUrl = Number.isFinite(scaleArg) && scaleArg > 0;
    const scale = clampScale(scaleFromUrl ? scaleArg : devicePixelRatio);

    const presRaw = params.get("pres");
    const playbackResolutionArg = presRaw !== null ? parseInt(presRaw, 10) : NaN;
    const presHz = Number.isFinite(playbackResolutionArg) && playbackResolutionArg > 0
        ? Math.min(1000, Math.max(1, playbackResolutionArg))
        : (lowPerfMode ? 60 : 120);
    const playbackResolutionMs = 1000 / presHz;

    return { lowPerfMode, scale, scaleFromUrl, playbackResolutionMs };
}

export function getScrollSpeedPx(index: number, scale: number): number {
    const speeds = [Math.max(1, scaleValue(2, scale)), Math.max(1, scaleValue(4, scale)), 0.25, 1];
    return speeds[index]!;
}

export function getNextScrollSpeedIndex(index: number): number {
    return (index + 1) % ROLL_SCROLL_SPEED_COUNT;
}

export function getPlaySpeedFactor(index: number): number {
    return PLAY_SPEEDS[index]!;
}

export function getNextPlaySpeedIndex(index: number): number {
    return (index + 1) % PLAY_SPEEDS.length;
}

export function getCappedPlayIndex(index: number): number {
    return Math.max(0, Math.min(index, PLAY_SPEEDS.length - 1));
}
