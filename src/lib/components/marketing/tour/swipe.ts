// Safari can resize the viewport and keep scrolling after a finger lifts.
// Take one step per vertical gesture and let the camera finish the move.
export function enableSwipes(root: HTMLElement, step: (direction: number) => void, preview: (offset: number) => void) {
	let start: { x: number; y: number; time: number } | undefined;
	let committed = false;
	let dragged = false;

	function letBrowserScroll(target: EventTarget | null) {
		if ((window.visualViewport?.scale ?? 1) > 1.01) return true;
		const screen = target instanceof Element && target.closest('.tour-screen');
		return screen && screen.scrollHeight > screen.clientHeight + 1 && getComputedStyle(screen).overflowY === 'auto';
	}

	function reset() {
		if (dragged && !committed) preview(0);
		start = undefined;
		committed = false;
		dragged = false;
		root.classList.remove('dragging');
		root.style.removeProperty('--pull');
	}

	function startSwipe(event: TouchEvent) {
		reset();
		if (event.touches.length !== 1 || letBrowserScroll(event.target)) return;
		const point = event.touches[0];
		// Leave edge navigation, pinch zoom and scrollable content to the browser.
		if (point.clientX < 16 || point.clientX > innerWidth - 16) return;
		start = { x: point.clientX, y: point.clientY, time: event.timeStamp };
	}

	function move(event: TouchEvent) {
		if (!start || event.touches.length !== 1) return;
		const dy = start.y - event.touches[0].clientY;
		const dx = start.x - event.touches[0].clientX;
		if (!dragged && Math.abs(dx) > Math.max(8, Math.abs(dy))) return reset();
		if (!dragged && Math.abs(dy) < 5) return;
		if (event.cancelable) event.preventDefault();
		if (committed) return;
		dragged = true;
		const threshold = Math.min(76, innerHeight * 0.11);
		if (Math.abs(dy) >= threshold) {
			committed = true;
			root.classList.remove('dragging');
			root.style.removeProperty('--pull');
			step(Math.sign(dy));
		} else {
			preview(dy / threshold);
			root.classList.add('dragging');
			root.style.setProperty('--pull', -dy * 0.21 + 'px');
		}
	}

	function end(event: TouchEvent) {
		if (start && dragged && !committed) {
			const dy = start.y - event.changedTouches[0].clientY;
			const flick = event.timeStamp - start.time < 240;
			if (Math.abs(dy) >= (flick ? 18 : 40)) {
				committed = true;
				step(Math.sign(dy));
			}
		}
		reset();
	}

	// A mouse notch can fall short of the browser's snap threshold. Group
	// trackpad events so the momentum after a flick doesn't turn more pages.
	let lastWheel = 0;
	let lastDelta = 0;
	let distance = 0;
	let advancedAt: number | undefined;
	function wheel(event: WheelEvent) {
		if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		if (Math.abs(event.deltaX) >= Math.abs(event.deltaY) || letBrowserScroll(event.target)) return;
		event.preventDefault();
		const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? innerHeight : 1;
		const dy = event.deltaY * unit;
		const now = event.timeStamp;
		const renewed = advancedAt !== undefined && now - advancedAt > 470 && Math.abs(dy) >= Math.max(9, Math.abs(lastDelta));
		if (now - lastWheel > 150 || dy * lastDelta < 0 || renewed) {
			distance = 0;
			advancedAt = undefined;
		}
		lastWheel = now;
		lastDelta = dy;
		distance += dy;
		if (advancedAt === undefined && Math.abs(distance) >= 36) {
			advancedAt = now;
			step(Math.sign(distance));
		}
	}

	root.addEventListener('wheel', wheel, { passive: false });
	root.addEventListener('touchstart', startSwipe, { passive: true });
	root.addEventListener('touchmove', move, { passive: false });
	root.addEventListener('touchend', end, { passive: true });
	root.addEventListener('touchcancel', reset);
	return () => {
		root.removeEventListener('wheel', wheel);
		root.removeEventListener('touchstart', startSwipe);
		root.removeEventListener('touchmove', move);
		root.removeEventListener('touchend', end);
		root.removeEventListener('touchcancel', reset);
	};
}
