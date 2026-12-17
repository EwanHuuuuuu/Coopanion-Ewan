import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createPet } from '../packages/cortico-world-desktop-pet/web/kit/body.js';

const require = createRequire(import.meta.url);
const { createIconSource, iconsFrom } = require('../packages/cortico-world-desktop-pet/host/desktop-icons.cjs');

describe('desktop icons', () => {
  it('keeps the icons wholly on the page above the floor that no window overlaps, in page pixels, top to bottom', () => {
    // the pet window covers x 1000–3000, y 0–1400 on screen; its floor is at page y 1300
    const origin = { x: 1000, y: 0 }, view = { width: 2000, floor: 1300 };
    const icons = [
      { id: '0', x: 1010, y: 600, w: 48, h: 48 },
      { id: '1', x: 1010, y: 100, w: 48, h: 48 },
      { id: '2', x: 1500, y: 400, w: 48, h: 48 }, // under the window
      { id: '3', x: 10, y: 100, w: 48, h: 48 }, // on another display
      { id: '4', x: 1010, y: 1280, w: 48, h: 48 }, // reaches below the floor
    ];
    const rects = [{ x: 1400, y: 300, w: 400, h: 500 }];
    expect(iconsFrom(icons, rects, origin, view)).toEqual([
      { id: '1', x0: 10, y0: 100, x1: 58, y1: 148 },
      { id: '0', x0: 10, y0: 600, x1: 58, y1: 648 },
    ]);
  });

  it('reads nothing where there is no desktop list view to read', () => {
    expect(createIconSource({ screen: {}, platform: 'darwin' })).toMatchObject({ available: false });
    expect(createIconSource({ screen: {}, platform: 'darwin' }).list()).toBeNull();
  });
});

/** A kit body on a 1920×1040 stage with its floor at 1000, stepped by `run(seconds)`. */
function stage(icons) {
  const el = () => ({ setAttribute() {}, innerHTML: '', textContent: '' });
  const els = { petG: el(), shadowEl: el(), fxG: el(), propG: el() };
  const events = [];
  const ctl = createPet(els, {
    figure: { draw() {} }, sfx: { play() {} }, roam: 'off', startX: 1200,
    bounds: () => ({ W: 1920, H: 1040, floorY: 1000, S: .42 }),
    onEvent: (kind, detail) => { if (kind !== 'mode') events.push({ kind, ...detail }); },
    icons: () => icons.list,
  });
  const run = (seconds, until = () => false) => {
    for (let t = 0; t < seconds && !until(); t += 1 / 60) { ctl.step(1 / 60); ctl.render(); }
  };
  return { ctl, els, events, run };
}

describe('climbing onto a desktop icon', () => {
  const icon = { id: '3', x0: 400, y0: 500, x1: 448, y1: 548 };

  it('sets a ladder against the icon, climbs it and stands on the icon top, then reports the move arrived', () => {
    const icons = { list: [icon] };
    const { ctl, els, events, run } = stage(icons);
    expect(ctl.climbTo(icon, false, 7)).toBe(true);
    let ladder = false;
    run(30, () => { ladder ||= els.propG.innerHTML.includes('ladder'); return events.length > 0; });
    expect(ladder).toBe(true);
    expect(events).toEqual([{ kind: 'arrived', walkId: 7, x: 424 }]);
    expect(ctl.pet.perch).toMatchObject({ id: '3' });
    expect(ctl.pet.fy).toBe(500);
    run(2);
    expect(ctl.pet.ladder).toBeNull();
  });

  it('hops down to the floor before a walk, and falls when the icon it stands on goes', () => {
    const icons = { list: [icon] };
    const { ctl, events, run } = stage(icons);
    ctl.climbTo(icon, true, 1);
    run(30, () => events.length > 0);
    expect(ctl.walkTo(700, true, 2)).toBe(true);
    run(10, () => events.length > 1);
    expect(events[1]).toMatchObject({ kind: 'arrived', walkId: 2 });
    expect(ctl.pet.perch).toBeNull();
    expect(ctl.pet.fy).toBe(1000);

    ctl.climbTo(icon, true, 3);
    run(30, () => events.length > 2);
    icons.list = [];
    run(2);
    expect(ctl.pet.perch).toBeNull();
    expect(ctl.pet.fy).toBe(1000);
  });

  it('lets go of the ladder and reports the move interrupted when it is stopped mid-climb', () => {
    const high = { id: '5', x0: 900, y0: 300, x1: 948, y1: 348 };
    const { ctl, events, run } = stage({ list: [high] });
    ctl.climbTo(high, false, 13);
    run(30, () => ctl.pet.mode === 'climb');
    run(.5);
    expect(ctl.pet.fy).toBeLessThan(1000);
    ctl.stopWalk(13);
    run(2);
    expect(events).toEqual([expect.objectContaining({ kind: 'interrupted', walkId: 13 })]);
    expect(ctl.pet.fy).toBe(1000);
    expect(ctl.pet.perch).toBeNull();
  });

  it('declines an icon with no room above it for the body', () => {
    const top = { id: '0', x0: 10, y0: 10, x1: 58, y1: 58 };
    const { ctl } = stage({ list: [top] });
    expect(ctl.canPerch(top)).toBe(false);
    expect(ctl.climbTo(top, false, 1)).toBe(false);
  });
});

describe('clinging behind a desktop icon', () => {
  it('goes behind the icon it stands on, draws the icon over itself and leaves the icon to the pointer', async () => {
    const icon = { id: '3', x0: 400, y0: 500, x1: 448, y1: 548 };
    const el = () => ({ setAttribute() {}, innerHTML: '', textContent: '' });
    const els = { petG: el(), shadowEl: el(), fxG: el(), propG: el(), iconG: el(), frontG: el() };
    const asked = [], frames = [];
    const ctl = createPet(els, {
      figure: { draw(g, face, frame) { frames.push(frame); } }, sfx: { play() {} }, perches: true, startX: 1200,
      bounds: () => ({ W: 1920, H: 1040, floorY: 1000, S: .42 }), onEvent() {},
      icons: () => [icon], iconPicture: async (i) => { asked.push(i.id); return 'data:image/png;base64,AAAA'; },
    });
    const step = () => { ctl.step(1 / 60); ctl.render(); };
    expect(ctl.climbTo(icon, false, 0)).toBe(true);
    await Promise.resolve();
    expect(asked).toEqual(['3']);
    let clung = false;
    for (let i = 0; i < 60 * 900 && !clung; i++) { step(); clung = ctl.pet.cling && ctl.pet.mode === 'idle'; }
    expect(clung).toBe(true);
    expect(els.iconG.innerHTML).toContain('<image href="data:image/png;base64,AAAA"');
    // feet under the icon's top edge, the head over it
    expect(ctl.pet.fy).toBeGreaterThan(icon.y0);
    // the figure is told where the icon is, in its own units (x0 < x1 whichever way it faces), and where to draw its hands
    const last = frames.at(-1);
    expect(last.front).toBe(els.frontG);
    expect(last.cling.x0).toBeLessThan(last.cling.x1);
    expect(last.cling.y0).toBeLessThan(last.cling.y1);
    expect(last.cling.y1).toBeLessThanOrEqual(256 + 1e-6);
    expect(ctl.pointerDown({ x: 424, y: 530, t: 0 })).toBe(false);
    // it falls when the icon goes
    ctl.pet.perch.x0 += 100;
    for (let i = 0; i < 120; i++) step();
    expect(ctl.pet.perch).toBeNull();
    expect(ctl.pet.cling).toBe(false);
  });
});
