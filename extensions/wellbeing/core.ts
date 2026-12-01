// Pure logic of the wellbeing reminders: config, timing and animation frames.
// No Pi imports, so it can be tested with `node --test` and reused anywhere.
// Port of gentle-shell-gpui's water reminder (crates/core/src/hydration.rs and
// crates/app/src/features/hydration) plus a new "stand up" reminder.

export type Kind = "water" | "stand";

export const WATER_INTERVALS = [20, 30, 45, 60, 90, 120] as const;
export const STAND_INTERVALS = [20, 30, 45, 60] as const;
export const INTERVALS: Record<Kind, readonly number[]> = { water: WATER_INTERVALS, stand: STAND_INTERVALS };

export interface Reminder {
	enabled: boolean;
	everyMinutes: number;
}
export interface Config {
	water: Reminder;
	stand: Reminder;
	/** false: show the final card only, without moving frames. */
	animate: boolean;
}

export const DEFAULTS: Config = {
	water: { enabled: true, everyMinutes: 60 },
	stand: { enabled: true, everyMinutes: 20 },
	animate: true,
};

export const DURATION_MS: Record<Kind, number> = { water: 6000, stand: 8000 };
/** A static card (animate=false) stays this long. */
export const STILL_MS = 4000;

function parseReminder(value: unknown, kind: Kind): Reminder {
	const fallback = DEFAULTS[kind];
	const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
	const minutes = typeof v.everyMinutes === "number" && INTERVALS[kind].includes(v.everyMinutes) ? v.everyMinutes : fallback.everyMinutes;
	return { enabled: typeof v.enabled === "boolean" ? v.enabled : fallback.enabled, everyMinutes: minutes };
}

/** Anything missing or out of the offered intervals falls back field by field. */
export function parseConfig(value: unknown): Config {
	const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
	return {
		water: parseReminder(v.water, "water"),
		stand: parseReminder(v.stand, "stand"),
		animate: typeof v.animate === "boolean" ? v.animate : DEFAULTS.animate,
	};
}

/**
 * Milliseconds from `elapsedMs` (time since launch) to the next reminder, or
 * null while it is off. Reminders fall on whole multiples of the interval from
 * launch; never zero: one due right now has just shown.
 */
export function untilNext(reminder: Reminder, elapsedMs: number): number | null {
	if (!reminder.enabled) return null;
	const every = Math.max(1, reminder.everyMinutes) * 60_000;
	return every - (Math.max(0, elapsedMs) % every);
}

export function label(minutes: number): string {
	if (minutes === 60) return "1 hour";
	if (minutes === 120) return "2 hours";
	return `${minutes} min`;
}

// ───────────────────────── animation ─────────────────────────

export interface Paint {
	/** Water blue. */
	water(text: string, strength: number): string;
	title(text: string): string;
	body(text: string): string;
	dim(text: string): string;
}

/** Colorless paint, for tests and NO_COLOR. */
export const PLAIN: Paint = { water: (t) => t, title: (t) => t, body: (t) => t, dim: (t) => t };

const smooth = (t: number) => {
	const c = Math.min(1, Math.max(0, t));
	return c * c * (3 - 2 * c);
};
const between = (t: number, from: number, to: number) => smooth((t - from) / (to - from));

export function noise(i: number, k: number): number {
	const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
	return x - Math.floor(x);
}

type Cell = { ch: string; paint?: (s: string) => string };

class Grid {
	readonly w: number;
	readonly h: number;
	readonly rows: Cell[][];
	constructor(w: number, h: number) {
		this.w = w;
		this.h = h;
		this.rows = Array.from({ length: h }, () => Array.from({ length: w }, () => ({ ch: " " }) as Cell));
	}
	set(x: number, y: number, ch: string, paint?: (s: string) => string) {
		if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
		this.rows[y][x] = { ch, paint };
	}
	text(y: number, s: string, paint?: (s: string) => string) {
		const clipped = s.length > this.w ? s.slice(0, this.w) : s;
		const x0 = Math.floor((this.w - clipped.length) / 2);
		for (let i = 0; i < clipped.length; i++) this.set(x0 + i, y, clipped[i], paint);
	}
	sprite(x0: number, y0: number, lines: readonly string[], paint?: (s: string) => string) {
		lines.forEach((line, dy) => {
			for (let dx = 0; dx < line.length; dx++) if (line[dx] !== " ") this.set(x0 + dx, y0 + dy, line[dx], paint);
		});
	}
	lines(): string[] {
		return this.rows.map((row) => row.map((c) => (c.paint ? c.paint(c.ch) : c.ch)).join(""));
	}
}

function fit(options: readonly string[], width: number): string {
	return options.find((o) => o.length <= width) ?? options[options.length - 1].slice(0, width);
}

/** Wrap the interior lines in a rounded border. Every line is exactly `w` wide. */
function framed(inner: string[], w: number, paint: Paint): string[] {
	const bar = "─".repeat(w - 2);
	return [paint.dim(`╭${bar}╮`), ...inner.map((l) => `${paint.dim("│")}${l}${paint.dim("│")}`), paint.dim(`╰${bar}╯`)];
}

/** The smallest panel the animations are laid out for. */
export const MIN_W = 40;
export const MIN_H = 14;

const FADE_FROM = 0.86;

/** The scene fills the whole terminal; null when it is too small for the layout. */
export function panelSize(cols: number, rows: number): { w: number; h: number } | null {
	return cols < MIN_W || rows < MIN_H ? null : { w: cols, h: rows };
}

// ── water ──

const DROPS = 18;
/** Wider screens get more rain, so it stays dense. */
const dropsFor = (innerWidth: number) => Math.min(60, Math.max(DROPS, Math.floor(innerWidth / 3)));
const RAIN_FOR = 0.42;
const FALL = 0.14;
const FALL_SPREAD = 0.07;
const SPLASH = 0.12;
const GLASS_H = 6;

function dropTiming(i: number): [number, number] {
	return [0.02 + RAIN_FOR * noise(i, 2), FALL + FALL_SPREAD * noise(i, 3)];
}

/** Share of drops that have landed by `t`: how full the glass is. */
export function waterLevel(t: number, drops = DROPS): number {
	let landed = 0;
	for (let i = 0; i < drops; i++) {
		const [start, fall] = dropTiming(i);
		if (t >= start + fall) landed++;
	}
	return landed / drops;
}

export function waterFrame(t: number, w: number, h: number, every: number, paint: Paint, still = false): string[] {
	const iw = w - 2;
	const ih = h - 2;
	const g = new Grid(iw, ih);
	const fade = 1 - between(t, FADE_FROM, 0.98);
	const drops = dropsFor(iw);
	const level = still ? 1 : waterLevel(t, drops);
	// Glass and text are centred; the rain falls over the whole screen and lands near the bottom.
	const top = Math.max(0, Math.floor((ih - (GLASS_H + 3)) / 2));
	const glassTop = top;
	const floor = ih - 3;
	const blue = (strength: number) => (s: string) => paint.water(s, Math.max(0, Math.min(1, strength)));

	if (!still) {
		for (let i = 0; i < drops; i++) {
			const [start, fall] = dropTiming(i);
			const age = (t - start) / fall;
			if (age < 0) continue;
			const x = 1 + Math.floor(noise(i, 1) * (iw - 2));
			const land = floor - (i % 4);
			if (age < 1) {
				const y = Math.round(age * age * land);
				g.set(x, y, "o", blue(fade));
				g.set(x, y - 1, ".", blue(fade * 0.5));
				continue;
			}
			const s = (t - start - fall) / SPLASH;
			if (s >= 1) continue;
			const a = (1 - s) * fade;
			const r = 1 + Math.floor(smooth(s) * 4);
			g.set(x - r, land, "~", blue(a));
			g.set(x + r, land, "~", blue(a));
			if (r > 1) {
				g.set(x - r + 1, land, "-", blue(a * 0.6));
				g.set(x + r - 1, land, "-", blue(a * 0.6));
			}
			g.set(x, land - 1 - Math.round(2 * Math.sin(Math.PI * s)), "'", blue(a));
		}
	}

	// The glass, opaque over the rain: walls, a base, water rising from the bottom.
	const cx = Math.floor(iw / 2);
	const inside = GLASS_H - 2;
	const filled = Math.round(level * inside);
	for (let row = 0; row < GLASS_H; row++) {
		const y = glassTop + row;
		const half = 4 - Math.floor((row * 2) / GLASS_H);
		for (let x = cx - half - 1; x <= cx + half + 1; x++) g.set(x, y, " ");
		if (row === GLASS_H - 1) {
			for (let x = cx - half; x <= cx + half; x++) g.set(x, y, "▀", paint.body);
			continue;
		}
		g.set(cx - half, y, "│", paint.body);
		g.set(cx + half, y, "│", paint.body);
		const fromBottom = GLASS_H - 1 - row;
		if (fromBottom >= 1 && fromBottom <= filled) {
			for (let x = cx - half + 1; x < cx + half; x++) g.set(x, y, fromBottom === filled ? "▒" : "█", blue(1));
		}
	}

	const shown = between(t, 0.08, 0.28) * fade;
	if (still || shown > 0.5) {
		const textPaint = fade < 0.5 ? paint.dim : paint.title;
		g.text(top + GLASS_H + 1, "Time for some water", textPaint);
		g.text(top + GLASS_H + 2, fit([`A glass now, and another in ${label(every)}.`, `Another glass in ${label(every)}.`, "Drink some water."], iw), fade < 0.5 ? paint.dim : paint.body);
	}
	return framed(g.lines(), w, paint);
}

// ── stand up ──

const SIT = ["  O  ", " /|\\_", "  |_|", " _/ \\"] as const;
const STAND = ["  O  ", " /|\\ ", "  |  ", " / \\ ", " | | "] as const;
const ARMS_UP = [" \\O/ ", "  |  ", "  |  ", " / \\ ", " | | "] as const;
const SIDE_L = [" _O  ", "/ |  ", "  |_ ", " / \\ ", " | | "] as const;
const SIDE_R = ["  O_ ", "  | \\", " _|  ", " / \\ ", " | | "] as const;
const STRETCH = [ARMS_UP, SIDE_L, ARMS_UP, SIDE_R] as const;

export function standFrame(t: number, w: number, h: number, every: number, paint: Paint, still = false): string[] {
	const iw = w - 2;
	const ih = h - 2;
	const g = new Grid(iw, ih);
	const fade = 1 - between(t, FADE_FROM, 0.98);
	// A 10-row block (figure, floor, bar, text) centred on screen; floorY is the row the feet stand on.
	const blockTop = Math.max(0, Math.floor((ih - 10) / 2));
	const floorY = blockTop + 4;
	const cx = Math.floor(iw / 2);
	const accent = paint.title;

	const phase = still ? 3 : t < 0.26 ? 0 : t < 0.4 ? 1 : t < 0.5 ? 2 : 3;
	const floorLine = "▔".repeat(Math.min(iw - 4, 30));
	g.text(floorY + 1, floorLine, paint.dim);

	if (phase === 0) {
		// Sitting at the desk, the desk a little in front.
		g.sprite(cx - 2, floorY - 3, SIT, paint.body);
		g.sprite(cx + 4, floorY - 2, ["___", "|_|"], paint.dim);
	} else {
		// The chair stays behind, pushed back as the figure rises.
		g.sprite(cx - 9, floorY - 1, ["|_", "|_|"], paint.dim);
		if (phase === 1) {
			g.sprite(cx - 2, floorY - 4 + 1, STAND, paint.body);
		} else {
			const beat = Math.floor(((t - 0.5) / 0.38) * 8);
			const pose = still ? ARMS_UP : phase === 2 ? STAND : STRETCH[((beat % 4) + 4) % 4];
			g.sprite(cx - 2, floorY - 4, pose, accent);
			if (phase === 3 && !still) {
				const span = Math.min(iw - 2, 60);
				for (let k = 0; k < 6 + Math.floor(span / 10); k++) {
					const on = Math.floor(t * 14 + k * 3) % 3 === 0;
					if (!on) continue;
					const sx = cx - Math.floor(span / 2) + Math.floor(noise(k, 7) * span);
					const sy = floorY - 6 + Math.floor(noise(k, 8) * 6);
					g.set(sx, sy, k % 2 ? "+" : "*", paint.dim);
				}
			}
		}
	}

	// Progress of the stretch, filling while the figure moves.
	const barW = Math.min(20, iw - 8);
	const p = still ? 1 : between(t, 0.4, 0.88);
	const fill = Math.round(p * barW);
	g.text(floorY + 3, `[${"#".repeat(fill)}${"-".repeat(barW - fill)}]`, paint.body);

	const shown = between(t, 0.06, 0.22) * fade;
	if (still || shown > 0.5) {
		g.text(floorY + 4, "Time to stand up", fade < 0.5 ? paint.dim : paint.title);
		g.text(floorY + 5, fit([`${label(every)} sitting. Stretch, walk, look far away.`, "Stretch, walk, look far away.", "Stand up and stretch."], iw), fade < 0.5 ? paint.dim : paint.body);
	}
	return framed(g.lines(), w, paint);
}

export function frame(kind: Kind, t: number, w: number, h: number, every: number, paint: Paint, still = false): string[] {
	return (kind === "water" ? waterFrame : standFrame)(t, w, h, every, paint, still);
}

// ───────────────────────── /wellbeing command ─────────────────────────

export const USAGE = [
	"/wellbeing                 show the settings",
	"/wellbeing on|off          both reminders",
	"/wellbeing water on|off|<min>   (20 30 45 60 90 120)",
	"/wellbeing stand on|off|<min>   (20 30 45 60)",
	"/wellbeing motion on|off   animation or a still card",
	"/wellbeing test water|stand    show one now",
].join("\n");

export function describe(config: Config): string {
	const one = (name: string, r: Reminder) => `${name}: ${r.enabled ? `every ${label(r.everyMinutes)}` : "off"}`;
	return `${one("water", config.water)}, ${one("stand", config.stand)}, motion ${config.animate ? "on" : "off"}`;
}

export type CommandResult = { config: Config; message: string } | { test: Kind } | { error: string };

export function applyCommand(config: Config, args: string): CommandResult {
	const [a, b] = args.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const switchOf = (v: string | undefined) => (v === "on" ? true : v === "off" ? false : undefined);
	const done = (next: Config): CommandResult => ({ config: next, message: describe(next) });
	if (a === undefined || a === "status") return { config, message: describe(config) };
	if (a === "test") return b === "water" || b === "stand" ? { test: b } : { error: `Usage:\n${USAGE}` };
	if (a === "on" || a === "off") {
		const enabled = a === "on";
		return done({ ...config, water: { ...config.water, enabled }, stand: { ...config.stand, enabled } });
	}
	if (a === "motion") {
		const on = switchOf(b);
		return on === undefined ? { error: `Usage:\n${USAGE}` } : done({ ...config, animate: on });
	}
	if (a === "water" || a === "stand") {
		const on = switchOf(b);
		if (on !== undefined) return done({ ...config, [a]: { ...config[a], enabled: on } });
		const minutes = Number(b);
		if (!INTERVALS[a].includes(minutes)) return { error: `${a}: pick on, off or ${INTERVALS[a].join(", ")} minutes.` };
		return done({ ...config, [a]: { enabled: true, everyMinutes: minutes } });
	}
	return { error: `Unknown option "${a}".\n${USAGE}` };
}
