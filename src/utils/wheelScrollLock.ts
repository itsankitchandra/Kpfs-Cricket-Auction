export interface WheelCircleRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Returns true strictly when (clientX, clientY) falls inside the inscribed circle
 * of the roulette wheel element (excluding square corners outside the circle).
 */
export function isPointInsideWheelCircle(
  clientX: number,
  clientY: number,
  rect: WheelCircleRect | null | undefined
): boolean {
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const radius = Math.min(rect.width, rect.height) / 2;
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || radius <= 0) return false;
  const dx = clientX - cx;
  const dy = clientY - cy;
  return dx * dx + dy * dy <= radius * radius;
}

/**
 * Collects any vertically scrollable ancestor elements so page + container scroll remain locked
 * while a finger or cursor is pressed anywhere inside the circular roulette wheel.
 */
function findScrollableAncestors(el: HTMLElement): Array<{
  node: HTMLElement;
  scrollTop: number;
  scrollLeft: number;
  prevOverscrollY: string;
}> {
  const result: Array<{
    node: HTMLElement;
    scrollTop: number;
    scrollLeft: number;
    prevOverscrollY: string;
  }> = [];
  if (typeof window === 'undefined') return result;

  let cur: HTMLElement | null = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const cs = window.getComputedStyle(cur);
    const oy = cs.overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight) {
      result.push({
        node: cur,
        scrollTop: cur.scrollTop,
        scrollLeft: cur.scrollLeft,
        prevOverscrollY: cur.style.overscrollBehaviorY,
      });
    }
    cur = cur.parentElement;
  }
  return result;
}

/**
 * Attaches silent background scroll-blocking listeners to the circular roulette wheel element.
 * While finger/cursor is pressed anywhere inside the wheel circle, vertical/horizontal page scroll
 * is locked; touching or scrolling anywhere outside the wheel circle keeps normal scroll active.
 */
export function attachCircularWheelScrollLock(discEl: HTMLElement): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let isLocked = false;
  let lockedScrollX = 0;
  let lockedScrollY = 0;
  let prevHtmlOverscrollY = '';
  let prevBodyUserSelect = '';
  let prevBodyWebkitUserSelect = '';
  let lockedAncestors: ReturnType<typeof findScrollableAncestors> = [];
  const activePointerIds = new Set<number>();

  const pinScrollPositions = () => {
    if (window.scrollX !== lockedScrollX || window.scrollY !== lockedScrollY) {
      window.scrollTo(lockedScrollX, lockedScrollY);
    }
    for (const entry of lockedAncestors) {
      if (entry.node.scrollTop !== entry.scrollTop) {
        entry.node.scrollTop = entry.scrollTop;
      }
      if (entry.node.scrollLeft !== entry.scrollLeft) {
        entry.node.scrollLeft = entry.scrollLeft;
      }
    }
  };

  const lockScroll = () => {
    if (isLocked) return;
    isLocked = true;
    lockedScrollX = window.scrollX;
    lockedScrollY = window.scrollY;
    lockedAncestors = findScrollableAncestors(discEl);
    prevHtmlOverscrollY = document.documentElement.style.overscrollBehaviorY;
    prevBodyUserSelect = document.body.style.userSelect;
    prevBodyWebkitUserSelect = (
      document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }
    ).webkitUserSelect ?? '';

    document.documentElement.style.overscrollBehaviorY = 'none';
    document.body.style.userSelect = 'none';
    (
      document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }
    ).webkitUserSelect = 'none';
    for (const entry of lockedAncestors) {
      entry.node.style.overscrollBehaviorY = 'none';
    }
  };

  const unlockScroll = () => {
    activePointerIds.clear();
    if (!isLocked) return;
    isLocked = false;
    document.documentElement.style.overscrollBehaviorY = prevHtmlOverscrollY;
    document.body.style.userSelect = prevBodyUserSelect;
    (
      document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }
    ).webkitUserSelect = prevBodyWebkitUserSelect;
    for (const entry of lockedAncestors) {
      entry.node.style.overscrollBehaviorY = entry.prevOverscrollY;
    }
    lockedAncestors = [];
  };

  const onDiscPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!isPointInsideWheelCircle(e.clientX, e.clientY, discEl.getBoundingClientRect())) {
      return;
    }
    activePointerIds.add(e.pointerId);
    lockScroll();
  };

  const onDiscTouchStart = (e: TouchEvent) => {
    const rect = discEl.getBoundingClientRect();
    const hitsWheel = Array.from(e.touches).some((t) =>
      isPointInsideWheelCircle(t.clientX, t.clientY, rect)
    );
    if (!hitsWheel) return;
    lockScroll();
  };

  const onDiscTouchMove = (e: TouchEvent) => {
    if (!isLocked) return;
    if (e.cancelable) {
      e.preventDefault();
    }
    pinScrollPositions();
  };

  const onWindowTouchMove = (e: TouchEvent) => {
    if (!isLocked) return;
    if (e.cancelable) {
      e.preventDefault();
    }
    pinScrollPositions();
  };

  const onWindowWheel = (e: WheelEvent) => {
    if (!isLocked) return;
    if (e.cancelable) {
      e.preventDefault();
    }
    pinScrollPositions();
  };

  const onWindowScroll = () => {
    if (!isLocked) return;
    pinScrollPositions();
  };

  const onWindowPointerMove = (e: PointerEvent) => {
    if (!isLocked) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      unlockScroll();
    }
  };

  const onWindowPointerEnd = (e: PointerEvent) => {
    activePointerIds.delete(e.pointerId);
    if (activePointerIds.size === 0) {
      unlockScroll();
    }
  };

  const onWindowTouchEnd = (e: TouchEvent) => {
    if (e.touches.length === 0 && activePointerIds.size === 0) {
      unlockScroll();
    }
  };

  const onVisibilityOrBlur = () => {
    unlockScroll();
  };

  discEl.addEventListener('pointerdown', onDiscPointerDown, { passive: true, capture: true });
  discEl.addEventListener('touchstart', onDiscTouchStart, { passive: false, capture: true });
  discEl.addEventListener('touchmove', onDiscTouchMove, { passive: false, capture: true });
  window.addEventListener('touchmove', onWindowTouchMove, { passive: false, capture: true });
  window.addEventListener('wheel', onWindowWheel, { passive: false, capture: true });
  window.addEventListener('scroll', onWindowScroll, { passive: true, capture: true });
  window.addEventListener('pointermove', onWindowPointerMove, { passive: true, capture: true });
  window.addEventListener('pointerup', onWindowPointerEnd, { passive: true, capture: true });
  window.addEventListener('pointercancel', onWindowPointerEnd, { passive: true, capture: true });
  window.addEventListener('touchend', onWindowTouchEnd, { passive: true, capture: true });
  window.addEventListener('touchcancel', onWindowTouchEnd, { passive: true, capture: true });
  window.addEventListener('blur', onVisibilityOrBlur);
  document.addEventListener('visibilitychange', onVisibilityOrBlur);

  return () => {
    discEl.removeEventListener('pointerdown', onDiscPointerDown, { capture: true });
    discEl.removeEventListener('touchstart', onDiscTouchStart, { capture: true });
    discEl.removeEventListener('touchmove', onDiscTouchMove, { capture: true });
    window.removeEventListener('touchmove', onWindowTouchMove, { capture: true });
    window.removeEventListener('wheel', onWindowWheel, { capture: true });
    window.removeEventListener('scroll', onWindowScroll, { capture: true });
    window.removeEventListener('pointermove', onWindowPointerMove, { capture: true });
    window.removeEventListener('pointerup', onWindowPointerEnd, { capture: true });
    window.removeEventListener('pointercancel', onWindowPointerEnd, { capture: true });
    window.removeEventListener('touchend', onWindowTouchEnd, { capture: true });
    window.removeEventListener('touchcancel', onWindowTouchEnd, { capture: true });
    window.removeEventListener('blur', onVisibilityOrBlur);
    document.removeEventListener('visibilitychange', onVisibilityOrBlur);
    unlockScroll();
  };
}
