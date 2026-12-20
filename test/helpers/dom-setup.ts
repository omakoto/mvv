import fs from 'node:fs';
import path from 'node:path';
import $ from 'jquery';
import { vi } from 'vitest';

const indexHtmlPath = path.resolve(process.cwd(), 'src', 'index.html');
const rawHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
const bodyTagMatch = rawHtml.match(/<body([^>]*)>([\s\S]*?)<\/body>/i);
const bodyAttrs = bodyTagMatch ? bodyTagMatch[1]! : '';
const bodyTabIndexMatch = bodyAttrs.match(/tabindex\s*=\s*["']([^"']+)["']/i);
const bodyInnerHtml = (bodyTagMatch ? bodyTagMatch[2]! : '').replace(/<script[\s\S]*?<\/script>/gi, '');

export function setupMvvDom(): void {
    document.body.innerHTML = bodyInnerHtml;
    if (bodyTabIndexMatch) {
        document.body.setAttribute('tabindex', bodyTabIndexMatch[1]!);
    } else {
        document.body.removeAttribute('tabindex');
    }
    (globalThis as any).$ = $;
    (globalThis as any).jQuery = $;
}

export interface MockCanvasContext {
    fillStyle: string;
    strokeStyle: string;
    lineWidth: number;
    font: string;
    textAlign: string;
    imageSmoothingEnabled: boolean;
    fillRect: ReturnType<typeof vi.fn>;
    drawImage: ReturnType<typeof vi.fn>;
    strokeText: ReturnType<typeof vi.fn>;
    fillText: ReturnType<typeof vi.fn>;
    setLineDash: ReturnType<typeof vi.fn>;
    beginPath: ReturnType<typeof vi.fn>;
    moveTo: ReturnType<typeof vi.fn>;
    lineTo: ReturnType<typeof vi.fn>;
    rect: ReturnType<typeof vi.fn>;
    stroke: ReturnType<typeof vi.fn>;
}

export function createMockCanvasContext(): MockCanvasContext {
    return {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        imageSmoothingEnabled: true,
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        strokeText: vi.fn(),
        fillText: vi.fn(),
        setLineDash: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        rect: vi.fn(),
        stroke: vi.fn(),
    };
}

export function installMockCanvasContexts(): Map<string, MockCanvasContext> {
    const contexts = new Map<string, MockCanvasContext>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        const key = this.id || 'unnamed';
        let ctx = contexts.get(key);
        if (!ctx) {
            ctx = createMockCanvasContext();
            contexts.set(key, ctx);
        }
        return ctx as unknown as CanvasRenderingContext2D;
    });
    return contexts;
}
