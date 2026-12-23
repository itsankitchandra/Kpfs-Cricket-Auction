import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attachCircularWheelScrollLock,
  isPointInsideWheelCircle,
} from '../src/utils/wheelScrollLock.ts';

function createMockEventTarget() {
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  return {
    addEventListener(type: string, fn: (e: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, event: unknown) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

test('isPointInsideWheelCircle detects points strictly inside circular roulette disc and excludes square corners', () => {
  const wheelRect = { left: 100, top: 50, width: 400, height: 400 };

  assert.equal(isPointInsideWheelCircle(300, 250, wheelRect), true);
  assert.equal(isPointInsideWheelCircle(300, 120, wheelRect), true);
  assert.equal(isPointInsideWheelCircle(420, 250, wheelRect), true);
  assert.equal(isPointInsideWheelCircle(500, 250, wheelRect), true);
  assert.equal(isPointInsideWheelCircle(300, 50, wheelRect), true);
  assert.equal(isPointInsideWheelCircle(440, 390, wheelRect), true);

  // Corners outside the inscribed circle return false
  assert.equal(isPointInsideWheelCircle(100, 50, wheelRect), false);
  assert.equal(isPointInsideWheelCircle(495, 55, wheelRect), false);
  assert.equal(isPointInsideWheelCircle(495, 445, wheelRect), false);

  // Outside rect or invalid rects return false
  assert.equal(isPointInsideWheelCircle(40, 250, wheelRect), false);
  assert.equal(isPointInsideWheelCircle(300, 480, wheelRect), false);
  assert.equal(isPointInsideWheelCircle(100, 100, null), false);
  assert.equal(isPointInsideWheelCircle(0, 0, { left: 0, top: 0, width: 0, height: 0 }), false);
});

test('attachCircularWheelScrollLock blocks touchmove & wheel when pressing inside wheel and restores outside / on release', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;

  const mockWindowTarget = createMockEventTarget();
  const mockDocTarget = createMockEventTarget();
  const mockDiscTarget = createMockEventTarget();

  let scrollX = 0;
  let scrollY = 120;

  const mockWindow = {
    addEventListener: mockWindowTarget.addEventListener,
    removeEventListener: mockWindowTarget.removeEventListener,
    get scrollX() {
      return scrollX;
    },
    get scrollY() {
      return scrollY;
    },
    scrollTo(x: number, y: number) {
      scrollX = x;
      scrollY = y;
    },
    getComputedStyle() {
      return { overflowY: 'visible' };
    },
  };

  const mockDocument = {
    addEventListener: mockDocTarget.addEventListener,
    removeEventListener: mockDocTarget.removeEventListener,
    documentElement: { style: { overscrollBehaviorY: '' } },
    body: { style: { userSelect: '', webkitUserSelect: '' } },
  };

  const mockDisc = {
    parentElement: null,
    addEventListener: mockDiscTarget.addEventListener,
    removeEventListener: mockDiscTarget.removeEventListener,
    getBoundingClientRect: () => ({ left: 100, top: 100, width: 400, height: 400 }),
  };

  Object.assign(globalThis, { window: mockWindow, document: mockDocument });

  try {
    const cleanup = attachCircularWheelScrollLock(mockDisc as unknown as HTMLElement);

    // 1. Touching corner OUTSIDE circle does NOT lock scroll
    mockDiscTarget.dispatch('touchstart', {
      touches: [{ clientX: 105, clientY: 105 }],
    });
    let prevented = false;
    mockWindowTarget.dispatch('touchmove', {
      cancelable: true,
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.equal(prevented, false);

    // 2. Pressing finger/cursor INSIDE circle blocks touchmove, wheel & accidental scroll
    mockDiscTarget.dispatch('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 300,
      clientY: 300,
    });

    let touchPrevented = false;
    mockWindowTarget.dispatch('touchmove', {
      cancelable: true,
      preventDefault: () => {
        touchPrevented = true;
      },
    });
    assert.equal(touchPrevented, true);

    let wheelPrevented = false;
    mockWindowTarget.dispatch('wheel', {
      cancelable: true,
      preventDefault: () => {
        wheelPrevented = true;
      },
    });
    assert.equal(wheelPrevented, true);

    scrollY = 260;
    mockWindowTarget.dispatch('scroll', {});
    assert.equal(scrollY, 120);

    // 3. Releasing cursor unlocks scroll immediately
    mockWindowTarget.dispatch('pointerup', { pointerId: 1 });

    let afterReleaseWheelPrevented = false;
    mockWindowTarget.dispatch('wheel', {
      cancelable: true,
      preventDefault: () => {
        afterReleaseWheelPrevented = true;
      },
    });
    assert.equal(afterReleaseWheelPrevented, false);
    assert.equal(mockDocument.body.style.userSelect, '');

    cleanup();
    assert.equal(mockDiscTarget.listenerCount('pointerdown'), 0);
    assert.equal(mockWindowTarget.listenerCount('wheel'), 0);
  } finally {
    Object.assign(globalThis, { window: prevWindow, document: prevDocument });
  }
});
