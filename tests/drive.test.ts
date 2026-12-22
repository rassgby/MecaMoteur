import assert from "node:assert/strict";
import { test } from "node:test";
import { type DriveEvent, engage, handleAngle, reverse, type ScrewSpec, spin, swing, type Thread } from "../src/core/drive.ts";
import { deg } from "../src/core/geo.ts";

const spec: ScrewSpec = { at: [0, 0, 0], axis: [0, 1, 0], d: 6, length: 22, size: 8, turns: 2, lift: 14, torque: 9, rank: 0 };
const screw = (turns = 0, tight = true): Thread => ({ spec, turns, tight, angle: 0 });
const count = (e: DriveEvent[], k: DriveEvent) => e.filter((x) => x === k).length;

/** Va-et-vient de la main, degré par degré, jusqu'à l'événement attendu. */
function pump(t: Thread, s: ReturnType<typeof engage>, torque: boolean, until: DriveEvent, max = 60) {
  const events: DriveEvent[] = [];
  let a = s.hand;
  for (let i = 0; i < max; i++) {
    for (const dir of [s.way, -s.way])
      for (let k = 0; k < 60; k++) {
        a += deg(1) * dir;
        events.push(...swing(t, s, a, torque));
        if (events.includes(until)) return { events, strokes: i + 1 };
      }
  }
  return { events, strokes: max };
}

test("une vis serrée résiste, cède, puis sort en quelques allers-retours de cliquet", () => {
  const t = screw(), s = engage(0, 1);
  swing(t, s, deg(10), false);
  assert.equal(t.tight, true, "10° ne suffisent pas");
  assert.ok(handleAngle(s) < deg(6), "le manche résiste");
  const { events, strokes } = pump(t, s, false, "out");
  assert.equal(count(events, "broke"), 1);
  assert.ok(count(events, "notch") > 10, "le cliquet claque au retour");
  assert.equal(t.turns, 2);
  assert.ok(strokes >= 10 && strokes <= 15, `${strokes} allers-retours`);
});

test("le retour du cliquet ne dévisse ni ne revisse", () => {
  const t = screw(1, false), s = engage(0, 1);
  swing(t, s, deg(40), false);
  const before = t.turns;
  for (let a = 40; a > -40; a--) swing(t, s, deg(a), false);
  assert.equal(t.turns, before);
});

test("un tremblement de la main ne fait pas avancer la vis", () => {
  const t = screw(1, false), s = engage(0, 1);
  for (let i = 0; i < 500; i++) swing(t, s, deg(i % 2 ? 3 : 0), false);
  assert.ok(Math.abs(t.turns - 1) < 0.02, `${t.turns}`);
});

test("un tour complet de la main fait un tour de vis", () => {
  const t = screw(0, false), s = engage(deg(170), 1);
  for (let a = 170; a <= 530; a += 2) swing(t, s, deg(a > 180 ? a - 360 : a), false);
  assert.ok(Math.abs(t.turns - 1) < 1e-9, `${t.turns}`);
});

test("le cliquet amène au contact, seule la clé dynamométrique serre au couple", () => {
  const t = screw(2, false);
  const a = pump(t, engage(0, -1), false, "torqued", 40);
  assert.equal(t.turns, 0);
  assert.equal(t.tight, false);
  assert.equal(count(a.events, "torqued"), 0);
  const b = pump(t, engage(1, -1), true, "torqued");
  assert.equal(t.tight, true);
  assert.equal(b.strokes, 1);
});

test("le déclic est refusé si l'ordre de serrage n'est pas respecté", () => {
  const t = screw(0, false), s = engage(0, -1);
  let asked = 0;
  for (let a = 0; a < 40; a++) swing(t, s, deg(-a), true, () => (asked++, false));
  assert.equal(asked, 1, "une seule question par effort");
  assert.equal(t.tight, false);
});

test("la visseuse sort une vis et s'arrête au contact", () => {
  const t = screw();
  assert.deepEqual(spin(t, 1, 0.5), ["broke"]);
  assert.deepEqual(spin(t, 1, 5), ["out"]);
  assert.deepEqual(spin(t, -1, 5), ["seated"]);
  assert.deepEqual(spin(t, -1, 5), []);
  assert.equal(t.tight, false);
});

test("inverser le cliquet ne fait pas sauter la vis", () => {
  const t = screw(1, false), s = engage(deg(30), 1);
  reverse(s);
  assert.deepEqual(swing(t, s, deg(30), false), []);
  swing(t, s, deg(0), false);
  assert.ok(Math.abs(t.turns - (1 - 30 / 360)) < 1e-9);
});
