import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, MIN_H, MIN_W, PLAIN, frame, label, panelSize, parseConfig, untilNext, waterLevel } from "../extensions/wellbeing/core.ts";

const MIN = 60_000;

test("reminders fall on multiples of the interval since launch", () => {
	const r = { enabled: true, everyMinutes: 30 };
	assert.equal(untilNext(r, 0), 30 * MIN);
	assert.equal(untilNext(r, 10 * MIN), 20 * MIN);
	assert.equal(untilNext(r, 60 * MIN), 30 * MIN); // just shown: a whole interval away
	assert.equal(untilNext({ ...r, everyMinutes: 45 }, 50 * MIN), 40 * MIN); // new interval keeps counting from launch
	assert.equal(untilNext({ ...r, enabled: false }, 10 * MIN), null);
});

test("defaults: water every hour, stand every 20 minutes, both on", () => {
	assert.deepEqual(parseConfig(undefined), DEFAULTS);
	assert.deepEqual(parseConfig(null), DEFAULTS);
	assert.equal(DEFAULTS.water.enabled && DEFAULTS.stand.enabled, true);
	assert.equal(DEFAULTS.water.everyMinutes, 60);
	assert.equal(DEFAULTS.stand.everyMinutes, 20);
});

test("config falls back field by field", () => {
	const c = parseConfig({ water: { enabled: false, everyMinutes: 7 }, stand: { everyMinutes: 45 }, animate: false });
	assert.deepEqual(c.water, { enabled: false, everyMinutes: 60 }); // 7 is not offered: keeps the switch, not the value
	assert.deepEqual(c.stand, { enabled: true, everyMinutes: 45 });
	assert.equal(c.animate, false);
	assert.equal(parseConfig({ stand: { everyMinutes: 90 } }).stand.everyMinutes, 20); // 90 is offered for water only
});

test("labels", () => {
	assert.equal(label(60), "1 hour");
	assert.equal(label(120), "2 hours");
	assert.equal(label(20), "20 min");
});

test("panel is skipped on small terminals", () => {
	assert.equal(panelSize(MIN_W - 1, MIN_H), null);
	assert.equal(panelSize(MIN_W, MIN_H - 1), null);
	assert.deepEqual(panelSize(MIN_W, MIN_H), { w: MIN_W, h: MIN_H });
	assert.deepEqual(panelSize(200, 60), { w: 200, h: 60 }); // the whole terminal
});

test("the glass is full before the fade", () => {
	assert.equal(waterLevel(0), 0);
	assert.equal(waterLevel(0.86), 1);
});

for (const kind of ["water", "stand"] as const) {
	test(`${kind}: every frame is exactly w x h, with no stray escapes`, () => {
		for (const [w, h] of [[200, 60], [54, 16], [40, 14]] as const) {
			for (let i = 0; i <= 60; i++) {
				const lines = frame(kind, i / 60, w, h, 20, PLAIN);
				assert.equal(lines.length, h);
				for (const line of lines) assert.equal([...line].length, w, `${kind} t=${i / 60} ${JSON.stringify(line)}`);
			}
		}
	});
	test(`${kind}: the still card carries the message`, () => {
		const text = frame(kind, 1, 54, 16, 20, PLAIN, true).join("\n");
		assert.match(text, kind === "water" ? /Time for some water/ : /Time to stand up/);
	});
}

test("water: the card says when the next glass is due", () => {
	assert.match(frame("water", 1, 54, 16, 60, PLAIN, true).join("\n"), /another in 1 hour/);
});

import { applyCommand } from "../extensions/wellbeing/core.ts";

test("/wellbeing changes one thing at a time and rejects what it does not offer", () => {
	const set = applyCommand(DEFAULTS, "stand 30");
	assert.ok("config" in set && set.config.stand.everyMinutes === 30 && set.config.water.everyMinutes === 60);
	const off = applyCommand(DEFAULTS, "water off");
	assert.ok("config" in off && !off.config.water.enabled && off.config.stand.enabled);
	const all = applyCommand(DEFAULTS, "off");
	assert.ok("config" in all && !all.config.water.enabled && !all.config.stand.enabled);
	assert.ok("error" in applyCommand(DEFAULTS, "stand 90"));
	assert.ok("error" in applyCommand(DEFAULTS, "nope"));
	assert.deepEqual(applyCommand(DEFAULTS, "test stand"), { test: "stand" });
	const motion = applyCommand(DEFAULTS, "motion off");
	assert.ok("config" in motion && motion.config.animate === false);
	assert.ok("message" in applyCommand(DEFAULTS, "") && !("error" in applyCommand(DEFAULTS, "")));
});
