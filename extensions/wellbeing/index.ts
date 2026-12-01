// gentle-wellbeing: water and stand-up reminders for Gentle Shell / Pi. MIT. Independent community extension.
// https://github.com/mariesqu/gentle-wellbeing
//   water  every hour       a short rain of drops fills a glass (port of gentle-shell-gpui's water reminder)
//   stand  every 20 minutes a figure gets up from the desk and stretches (new)
// On by default. Both fill the whole terminal for a few seconds as a non-capturing overlay: keys
// keep going to the editor, but the screen is covered while it plays.
// Settings: <agent dir>/wellbeing-reminders.json, changed with /wellbeing. Logic and frames: ./core.ts.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	DURATION_MS,
	STILL_MS,
	applyCommand,
	frame,
	label,
	panelSize,
	parseConfig,
	untilNext,
	MIN_H,
	MIN_W,
	PLAIN,
	type Config,
	type Kind,
	type Paint,
} from "./core.ts";

/// After a reminder shows, the next wait is measured from this much later, so a timer that
/// wakes a hair early cannot count the same one twice.
const SETTLE_MS = 1000;
const KINDS: readonly Kind[] = ["water", "stand"];

function configPath(): string {
	return join(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".gentle-shell", "agent"), "wellbeing-reminders.json");
}

function readConfig(): Config {
	try {
		return parseConfig(JSON.parse(readFileSync(configPath(), "utf8")));
	} catch {
		return parseConfig(undefined);
	}
}

function writeConfig(config: Config): void {
	const path = configPath();
	mkdirSync(join(path, ".."), { recursive: true });
	const tmp = `${path}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`);
	renameSync(tmp, path);
}

/// One clock per process: reminders count from when Gentle Shell opened, and /reload keeps it.
const G = globalThis as { __wellbeingStart?: number };
const START = (G.__wellbeingStart ??= Date.now());

const WATER_COLORS = [25, 33, 39, 51]; // dim -> bright blue (256-colour)

function makePaint(theme: { fg(color: string, text: string): string }): Paint {
	if (process.env.NO_COLOR) return PLAIN;
	return {
		water: (text, strength) => `\x1b[38;5;${WATER_COLORS[Math.min(3, Math.floor(strength * 4))]}m${text}\x1b[39m`,
		title: (text) => theme.fg("accent", text),
		body: (text) => theme.fg("muted", text),
		dim: (text) => theme.fg("dim", text),
	};
}

export default function (pi: ExtensionAPI) {
	let config = readConfig();
	let current: ExtensionContext | undefined;
	const timers: Partial<Record<Kind, ReturnType<typeof setTimeout>>> = {};
	const queue: Kind[] = [];
	let playing = false;

	const plainText = (kind: Kind) =>
		kind === "water" ? `Time for some water. A glass now, and another in ${label(config.water.everyMinutes)}.` : "Time to stand up. Stretch, walk, look far away.";

	/// Plays one reminder, then the next queued one. Never throws.
	const pump = () => {
		if (playing) return;
		const kind = queue.shift();
		if (!kind) return;
		const ctx = current;
		if (!ctx || !ctx.hasUI) return pump();
		playing = true;
		const release = () => {
			if (!playing) return;
			playing = false;
			pump();
		};
		try {
			const every = config[kind].everyMinutes;
			const still = !config.animate;
			const total = still ? STILL_MS : DURATION_MS[kind];
			const cols = process.stdout.columns ?? 80;
			const rows = process.stdout.rows ?? 24;
			const size = ctx.mode === "tui" ? panelSize(cols, rows) : null;
			if (!size) {
				// Not a TUI, or too small for the scene: say it in one line instead.
				ctx.ui.notify(plainText(kind), "info");
				return release();
			}
			const watchdog = setTimeout(release, total + 3000);
			void ctx.ui
				.custom<void>(
					(tui, theme, _keys, done) => {
						const paint = makePaint(theme);
						const t0 = Date.now();
						let finished = false;
						const timer = setInterval(() => {
							if (Date.now() - t0 >= total) finish();
							else tui.requestRender();
						}, 80);
						const finish = () => {
							if (finished) return;
							finished = true;
							clearInterval(timer);
							done();
						};
						return {
							render(width: number): string[] {
								const h = tui.terminal.rows;
								if (h < MIN_H || width < MIN_W) return [""];
								return frame(kind, Math.min(1, (Date.now() - t0) / total), width, h, every, paint, still);
							},
							invalidate() {},
							dispose() {
								finished = true;
								clearInterval(timer);
							},
						};
					},
					{ overlay: true, overlayOptions: { anchor: "top-left", width: "100%", nonCapturing: true } },
				)
				.catch(() => {})
				.finally(() => {
					clearTimeout(watchdog);
					release();
				});
		} catch {
			release();
		}
	};

	const enqueue = (kind: Kind) => {
		if (!queue.includes(kind)) queue.push(kind);
		pump();
	};

	const arm = (kind: Kind) => {
		clearTimeout(timers[kind]);
		const wait = untilNext(config[kind], Date.now() - START);
		if (wait === null) return;
		const timer = setTimeout(() => {
			enqueue(kind);
			const settle = setTimeout(() => arm(kind), SETTLE_MS);
			settle.unref?.();
			timers[kind] = settle;
		}, wait);
		timer.unref?.();
		timers[kind] = timer;
	};

	const armAll = () => KINDS.forEach(arm);
	const disarmAll = () => KINDS.forEach((k) => clearTimeout(timers[k]));

	pi.on("session_start", (_event, ctx) => {
		current = ctx;
		armAll();
	});
	pi.on("session_shutdown", () => {
		current = undefined;
		queue.length = 0;
		disarmAll();
	});

	pi.registerCommand("wellbeing", {
		description: "Water (hourly) and stand-up (every 20 min) reminders: /wellbeing [on|off|water N|stand N|motion on|off|test water|stand]",
		handler: async (args: string, ctx: ExtensionContext) => {
			const result = applyCommand(config, args ?? "");
			if ("error" in result) return ctx.ui.notify(result.error, "warning");
			if ("test" in result) {
				current = ctx;
				return enqueue(result.test);
			}
			if (result.config !== config) {
				config = result.config;
				try {
					writeConfig(config);
				} catch (error) {
					ctx.ui.notify(`Could not save the wellbeing settings: ${(error as Error).message}`, "warning");
				}
				armAll();
			}
			ctx.ui.notify(result.message, "info");
		},
	});
}
