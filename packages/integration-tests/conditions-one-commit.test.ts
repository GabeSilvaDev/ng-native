/**
 * A change of the device's conditions, and what the app binds from the same change, in one commit.
 *
 * `watchConditions` re-resolves the stylesheets when the colour scheme or the window's size
 * changes. `ColorScheme.current()` and `Screen.window()` follow the same change, and what is bound
 * from them is drawn by a change-detection pass. With the stylesheets committed inside the
 * listener and the pass left to Angular's scheduler, the screen was drawn twice, and in between
 * its colours were half in one scheme and half in the other.
 */
import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import { createComponent, ErrorHandler, type Type, type WritableSignal } from '@angular/core';
import { ColorScheme, currentConditions, watchConditions } from '@ng-native/device';
import { mount, type MountResult } from '@ng-native/platform';
import { createFakeFabric, settle, type FakeFabricNode } from '@ng-native/testing';
import { compileFixture } from './compile.ts';

const WHITE = 'white';
const BLACK = 'black';
const NAMES: Record<string, string> = {
  '#ffffff': WHITE,
  'rgb(255, 255, 255)': WHITE,
  '#000000': BLACK,
  'rgb(0, 0, 0)': BLACK,
};

let fixtures: Record<string, Type<unknown>>;
before(async () => {
  fixtures = (await compileFixture('fixtures/conditions-one-commit.ts')) as typeof fixtures;
});

/** A `react-native` whose colour scheme and window size the test changes. */
function fakeDevice() {
  let scheme = 'light';
  let size = { width: 390, height: 844, fontScale: 1 };
  const appearance = new Set<() => void>();
  const dimensions = new Set<(sizes: { window: object; screen: object }) => void>();
  const listen = <T>(listeners: Set<T>, listener: T) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  };
  const silent = { remove: () => {} };
  return {
    setScheme(next: string) {
      scheme = next;
      for (const listener of [...appearance]) listener();
    },
    resize(width: number, height: number) {
      size = { ...size, width, height };
      for (const listener of [...dimensions]) listener({ window: size, screen: size });
    },
    native: {
      Platform: { OS: 'android' },
      Dimensions: {
        get: () => size,
        addEventListener: (_: string, listener: () => void) => listen(dimensions, listener),
      },
      Appearance: {
        getColorScheme: () => scheme,
        setColorScheme: (next: string) => (scheme = next),
        addChangeListener: (listener: () => void) => listen(appearance, listener),
      },
      AccessibilityInfo: {
        isScreenReaderEnabled: async () => false,
        isReduceMotionEnabled: async () => false,
        isBoldTextEnabled: async () => false,
        addEventListener: () => silent,
      },
      AppState: { currentState: 'active', addEventListener: () => silent },
      PixelRatio: { get: () => 3, getFontScale: () => 1 },
      I18nManager: { isRTL: false },
    },
  };
}

const colours = (nodes: readonly FakeFabricNode[]): string[] =>
  nodes.flatMap((node) => {
    const own = node.props['backgroundColor'];
    return [...(own == null ? [] : [NAMES[String(own)] ?? String(own)]), ...colours(node.children)];
  });

describe('a change of conditions while watchConditions runs', () => {
  const host = globalThis as Record<string, unknown>;
  const original = host['require'];
  let device: ReturnType<typeof fakeDevice>;
  let app: MountResult | undefined;
  let stop: () => void;
  /** The colours on screen after each commit since `start`. */
  let drawn: string[][];
  let errors: unknown[];
  /** The opacity of the one view `EntersWhenWide` brings in. */
  let opacity: () => unknown;

  beforeEach(() => {
    device = fakeDevice();
    host['require'] = () => device.native;
    host['nativeFabricUIManager'] = {};
    drawn = [];
    errors = [];
  });

  afterEach(() => {
    stop();
    if (app && !app.applicationRef.destroyed) app.applicationRef.destroy();
    app = undefined;
    if (original === undefined) delete host['require'];
    else host['require'] = original;
    delete host['nativeFabricUIManager'];
  });

  /** Mount a fixture, watch the device, and record each commit from then on. */
  async function start(name: string): Promise<MountResult> {
    const fabric = createFakeFabric();
    const completeRoot = fabric.completeRoot;
    fabric.completeRoot = (...args) => {
      completeRoot.apply(fabric, args);
      drawn.push(colours(fabric.committed));
    };
    const panel = (nodes: readonly FakeFabricNode[]): FakeFabricNode | undefined => {
      for (const node of nodes) {
        const hit = node.props['testID'] === 'panel' ? node : panel(node.children);
        if (hit) return hit;
      }
      return undefined;
    };
    opacity = () => panel(fabric.committed)?.props['opacity'];
    app = mount(1, fixtures[name]!, fabric, {
      conditions: currentConditions(),
      providers: [
        {
          provide: ErrorHandler,
          useValue: { handleError: (error: unknown) => errors.push(error) },
        },
      ],
    });
    stop = watchConditions(app.engine);
    // Past the first frames, so what the mount drew has been seen.
    await new Promise((resolve) => setTimeout(resolve, 50));
    drawn.length = 0;
    return app;
  }

  it('draws a new colour scheme once, in the sheet and in what is bound', async () => {
    await start('BoundScheme');
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn, [[BLACK, BLACK]]);
    device.setScheme('light');
    await settle();
    assert.deepEqual(drawn.slice(1), [[WHITE, WHITE]]);
  });

  it('draws it before the turn ends, leaving no frame between', async () => {
    await start('BoundScheme');
    device.setScheme('dark');
    await Promise.resolve();
    assert.deepEqual(drawn, [[BLACK, BLACK]]);
  });

  it('draws it once in two attached views, as a screen of the native router is', async () => {
    const { applicationRef, engine } = await start('BoundScheme');
    const host = engine.createElement('view');
    engine.appendChild(engine.root, host);
    const screen = createComponent(fixtures['BoundScheme']!, {
      environmentInjector: applicationRef.injector,
      hostElement: host as unknown as Element,
    });
    applicationRef.attachView(screen.hostView);
    await settle();
    drawn.length = 0;
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn, [[BLACK, BLACK, BLACK, BLACK]]);
  });

  it('draws a scheme the app sets with ColorScheme.set() once', async () => {
    const { applicationRef } = await start('BoundScheme');
    applicationRef.injector.get(ColorScheme).set('dark');
    await settle();
    assert.deepEqual(drawn, [[BLACK, BLACK]]);
  });

  it('draws it once for a component that subscribed after watchConditions did', async () => {
    const { componentRef } = await start('LateScheme');
    componentRef.setInput('shown', true);
    await settle();
    drawn.length = 0;
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn, [[BLACK, BLACK]]);
  });

  it('draws a new window size once, in a media query and in what is bound', async () => {
    await start('BoundSize');
    device.resize(844, 390);
    await settle();
    assert.deepEqual(drawn, [[BLACK, BLACK]]);
  });

  it('draws a new scheme where nothing is bound, so change detection has no work', async () => {
    await start('SheetOnly');
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn, [[BLACK]]);
  });

  it('draws what a viewport watcher sets in the same turn', async () => {
    const { engine, componentRef } = await start('BoundWatcher');
    const { dark } = componentRef.instance as { dark: WritableSignal<boolean> };
    engine.watchViewport(() => dark.set(engine.conditions?.colorScheme === 'dark'));
    device.setScheme('dark');
    await Promise.resolve();
    assert.deepEqual(drawn.at(-1), [BLACK, BLACK]);
  });

  it('starts a view the change brings in from its animate.enter class', async () => {
    await start('EntersWhenWide');
    device.resize(844, 390);
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    assert.equal(opacity(), 0, 'on its first frame, not eased to from 1');
    // Its first frames are timers, late on a busy machine.
    const deadline = Date.now() + 2000;
    while (Number(opacity()) === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    const entering = Number(opacity());
    assert.ok(entering > 0 && entering < 1, `easing in, at ${entering}`);
  });

  for (const [how, bring] of [
    ['an ordinary pass', () => app!.componentRef.setInput('shown', true)],
    ['the change', () => device.resize(844, 390)],
  ] as const) {
    it(`eases nothing in a view ${how} brings in, before a frame has drawn it`, async () => {
      await start('SettlesWhenWide');
      bring();
      // Past the pass that settles it, and short of the frame timer's 16ms.
      for (let turn = 0; turn < 3; turn++) await settle();
      assert.equal(opacity(), 0);
    });
  }

  it('has a view the change brings in on screen when its afterNextRender runs', async () => {
    await start('ReadsTagInDark');
    const { tags } = fixtures['ReadsTag'] as unknown as { tags: (number | null)[] };
    tags.length = 0;
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn, [[BLACK]]);
    assert.equal(tags.length, 1);
    assert.equal(typeof tags[0], 'number');
  });

  it('tells a viewport watcher of the change once it is drawn', async () => {
    const { engine } = await start('BoundScheme');
    const seen: string[][][] = [];
    engine.watchViewport(() => seen.push([...drawn]));
    device.setScheme('dark');
    await settle();
    assert.deepEqual(seen, [[[BLACK, BLACK]]]);
  });

  it('draws the sheet and reports the error when a binding throws', async () => {
    await start('ThrowsInDark');
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn.at(-1), [BLACK]);
    assert.equal(errors.length, 1);
    assert.match(String(errors[0]), /no name in the dark/);
  });

  it('reports the error once when the pass that threw left views to check', async () => {
    await start('ThrowsInDarkTwice');
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn.at(-1), [BLACK, BLACK]);
    assert.equal(errors.length, 1);
  });

  it('still draws what a viewport watcher sets when a binding throws', async () => {
    const { engine, componentRef } = await start('ThrowsBesideWatcher');
    const { dark } = componentRef.instance as { dark: WritableSignal<boolean> };
    engine.watchViewport(() => dark.set(engine.conditions?.colorScheme === 'dark'));
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn.at(-1), [BLACK, BLACK]);
    assert.equal(errors.length, 1);
  });

  it('draws nothing more once the change itself destroys the app', async () => {
    const { applicationRef, engine } = await start('BoundScheme');
    engine.watchViewport(() => applicationRef.destroy());
    device.setScheme('dark');
    await settle();
    assert.deepEqual(drawn, [[BLACK, BLACK]]);
    assert.deepEqual(errors, []);
  });

  it('draws nothing once the watch is stopped or the app destroyed in the same turn', async () => {
    const { applicationRef, engine } = await start('SheetOnly');
    device.setScheme('dark');
    stop();
    await settle();
    assert.deepEqual(drawn, []);
    assert.equal(engine.conditions?.colorScheme, 'light');

    stop = watchConditions(engine);
    device.setScheme('light');
    applicationRef.destroy();
    drawn.length = 0;
    await settle();
    assert.deepEqual(drawn, []);
    assert.deepEqual(errors, []);
  });
});
