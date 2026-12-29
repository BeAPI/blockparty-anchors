/**
 * Frontend behavior for the Anchors List block.
 *
 * - Tracks which page section is in view: the active anchor is the last one
 *   whose top has crossed a reference line near the top of the viewport.
 * - Toggles an `is-active` class on the matching list item and link.
 * - Smooth-scrolls to the target on click and updates the URL hash.
 * - Syncs the active item from the current hash on load.
 * - Scrolls the active link into view inside the horizontal scroller.
 */

const BLOCK_SELECTOR = '.wp-block-blockparty-anchors-list';
const ITEM_SELECTOR = '.wp-block-blockparty-anchors-list__item';
const LINK_SELECTOR = '.wp-block-blockparty-anchors-list__link[href^="#"]';
const ACTIVE_CLASS = 'is-active';

/**
 * Extra distance below a target's reference line, in pixels, that still
 * counts as "reached". Absorbs sub-pixel rounding after a smooth scroll.
 */
const ACTIVATION_TOLERANCE = 8;

/**
 * Delay without scroll events after which a click-triggered smooth scroll is
 * considered finished, for browsers without the `scrollend` event.
 */
const SCROLL_IDLE_DELAY = 150;

/**
 * Longest time the active link stays locked on the clicked target.
 */
const CLICK_LOCK_MAX_DURATION = 2000;

/**
 * Keys that scroll the page, and so end a click-triggered smooth scroll.
 */
const SCROLL_KEYS = [
	'ArrowUp',
	'ArrowDown',
	'PageUp',
	'PageDown',
	'Home',
	'End',
	' ',
];

/**
 * Resolve hash targets for every in-page link in a list.
 *
 * @param {NodeList|HTMLAnchorElement[]} links Anchor links.
 * @return {Array<{ id: string, element: Element, link: HTMLAnchorElement }>} Matched targets.
 */
const getAnchorTargets = ( links ) => {
	const targets = [];

	links.forEach( ( link ) => {
		const href = link.getAttribute( 'href' ) || '';
		const id = href.slice( 1 );

		if ( ! id ) {
			return;
		}

		const element = document.getElementById( id );

		if ( element ) {
			targets.push( { id, element, link } );
		}
	} );

	return targets;
};

/**
 * Scroll an active link into view horizontally without moving the page.
 *
 * @param {HTMLElement} link Active list link.
 */
const scrollLinkIntoListView = ( link ) => {
	const scroller = link.closest(
		'.wp-block-blockparty-anchors-list__scroll'
	);

	if ( ! scroller ) {
		return;
	}

	const linkRect = link.getBoundingClientRect();
	const scrollerRect = scroller.getBoundingClientRect();

	if (
		linkRect.left >= scrollerRect.left &&
		linkRect.right <= scrollerRect.right
	) {
		return;
	}

	const nextScrollLeft =
		scroller.scrollLeft +
		( linkRect.left - scrollerRect.left ) -
		( scrollerRect.width - linkRect.width ) / 2;

	scroller.scrollTo( {
		left: Math.max( 0, nextScrollLeft ),
		behavior: 'smooth',
	} );
};

/**
 * Toggle active state on list items and links.
 *
 * @param {HTMLElement}                  list     List root.
 * @param {NodeList|HTMLAnchorElement[]} links    All list links.
 * @param {string|null}                  activeId Active target id, or null to clear every link.
 */
const updateActiveLink = ( list, links, activeId ) => {
	const currentId = list.dataset.activeAnchor || null;

	if ( currentId === activeId ) {
		return;
	}

	links.forEach( ( link ) => {
		const linkTarget = ( link.getAttribute( 'href' ) || '' ).slice( 1 );
		const parentItem = link.closest( ITEM_SELECTOR );
		const isActive = null !== activeId && linkTarget === activeId;

		link.classList.toggle( ACTIVE_CLASS, isActive );

		if ( isActive ) {
			link.setAttribute( 'aria-current', 'location' );
			scrollLinkIntoListView( link );
		} else {
			link.removeAttribute( 'aria-current' );
		}

		if ( parentItem ) {
			parentItem.classList.toggle( ACTIVE_CLASS, isActive );
		}
	} );

	if ( null === activeId ) {
		delete list.dataset.activeAnchor;
	} else {
		list.dataset.activeAnchor = activeId;
	}
};

/**
 * Read a CSS length in pixels, defaulting to 0 (for `auto` or invalid values).
 *
 * @param {string} value Computed CSS value.
 * @return {number} Value in pixels.
 */
const toPixels = ( value ) => {
	const parsed = parseFloat( value );

	return Number.isFinite( parsed ) ? parsed : 0;
};

/**
 * Compute the reference line of each target, in pixels from the viewport top.
 *
 * A click lands the target at its `scroll-margin-top` plus the root's
 * `scroll-padding-top`, so this is the natural reference line: it accounts for
 * the admin bar and for any sticky header the theme declares in CSS.
 *
 * Read on every refresh rather than cached: theme styles can change these values
 * after the script has started.
 *
 * @param {Array} targets Targets in document order.
 * @return {number[]} One line per target.
 */
const getReferenceLines = ( targets ) => {
	const scrollingElement =
		document.scrollingElement || document.documentElement;
	const scrollPadding = toPixels(
		window.getComputedStyle( scrollingElement ).scrollPaddingTop
	);

	return targets.map(
		( { element } ) =>
			scrollPadding +
			toPixels( window.getComputedStyle( element ).scrollMarginTop )
	);
};

/**
 * Whether the page cannot scroll any further down, including a page that
 * cannot scroll at all.
 *
 * @return {boolean} True when no further scrolling down is possible.
 */
const isScrolledToEnd = () => {
	const scrollingElement =
		document.scrollingElement || document.documentElement;

	return (
		Math.ceil( window.scrollY + window.innerHeight ) >=
		scrollingElement.scrollHeight - 1
	);
};

/**
 * Whether the page has been scrolled to its very bottom.
 *
 * False on a page that cannot scroll: there, the bottom is also the top, and
 * the reference line alone decides.
 *
 * @return {boolean} True when the page was scrolled and cannot go further down.
 */
const isAtPageBottom = () => window.scrollY > 0 && isScrolledToEnd();

/**
 * Whether a clicked target has reached the place a click scrolls it to: its
 * reference line, or as close as the page allows when it cannot scroll further
 * (at its bottom, or on a page that cannot scroll at all).
 *
 * @param {Element} element Target element.
 * @return {boolean} True when the click scroll has landed on this target.
 */
const hasReachedTarget = ( element ) => {
	const [ line ] = getReferenceLines( [ { element } ] );
	const { top } = element.getBoundingClientRect();

	if ( Math.abs( top - line ) <= ACTIVATION_TOLERANCE ) {
		return true;
	}

	return isScrolledToEnd() && top > line && top < window.innerHeight;
};

/**
 * Pick the active target from the current scroll position.
 *
 * The active target is the last one, in document order, whose top has crossed
 * its reference line. Before the first target, none is active. At the bottom of
 * the page, the last target visible in the viewport wins, so short final
 * sections that can never reach the line still get activated.
 *
 * @param {Array} targets Targets in document order.
 * @return {string|null} Active target id, or null before the first target.
 */
const getActiveIdFromScroll = ( targets ) => {
	const lines = getReferenceLines( targets );
	const atBottom = isAtPageBottom();
	let activeId = null;

	targets.forEach( ( { id, element }, index ) => {
		// Skip hidden targets (display: none): their rect is meaningless.
		if ( ! element.getClientRects().length ) {
			return;
		}

		const { top } = element.getBoundingClientRect();

		if (
			top <= lines[ index ] + ACTIVATION_TOLERANCE ||
			( atBottom && top < window.innerHeight )
		) {
			activeId = id;
		}
	} );

	return activeId;
};

/**
 * Initialize scroll-spy and click handling for one Anchors List block.
 *
 * @param {HTMLElement} list Block root element.
 */
const initAnchorsList = ( list ) => {
	const links = list.querySelectorAll( LINK_SELECTOR );

	if ( ! links.length ) {
		return;
	}

	const targets = getAnchorTargets( links );

	if ( ! targets.length ) {
		return;
	}

	let frameRequested = false;

	// While a click-triggered smooth scroll runs, the clicked target stays
	// active: the anchors crossed on the way must not overwrite it.
	let lockedTarget = null;
	// After the click scroll has landed, the clicked target is kept, even when
	// the scroll position would pick another anchor (short sections near the page
	// bottom), until a scroll moves the target on screen or the target leaves
	// the screen. Scroll anchoring (content above the viewport changing size)
	// fires scroll events but keeps the target in place, so it keeps the link.
	let keptTarget = null;
	// Top of the kept target in the viewport when the click landed, updated
	// only by layout changes: scrolls are measured from it, so a slow scroll
	// adds up frame after frame instead of being judged one frame at a time.
	let keptTop = 0;
	let layoutChanged = false;
	let idleTimer = null;
	let maxLockTimer = null;

	const refresh = () => {
		const isLayoutRefresh = layoutChanged;

		frameRequested = false;
		layoutChanged = false;

		if ( lockedTarget ) {
			return;
		}

		if ( keptTarget ) {
			const { top } = keptTarget.getBoundingClientRect();

			// A layout change (lazy image, font, accordion) keeps the clicked
			// link as long as its target stays on screen. A hidden or removed
			// target reports an empty rect (top 0): it no longer counts.
			if (
				keptTarget.isConnected &&
				keptTarget.getClientRects().length &&
				top >= 0 &&
				top < window.innerHeight
			) {
				if ( isLayoutRefresh ) {
					keptTop = top;
				}

				return;
			}

			keptTarget = null;
		}

		updateActiveLink( list, links, getActiveIdFromScroll( targets ) );
	};

	const requestRefresh = () => {
		if ( frameRequested ) {
			return;
		}

		frameRequested = true;
		window.requestAnimationFrame( refresh );
	};

	const clearLock = () => {
		lockedTarget = null;
		window.clearTimeout( idleTimer );
		window.clearTimeout( maxLockTimer );
		window.removeEventListener( 'scrollend', onScrollEnd );
	};

	// When the click scroll has landed, keep the clicked link (see keptTarget).
	// When something else moved the page (keyboard, scrollbar), recompute.
	const finishClickScroll = () => {
		if ( ! lockedTarget ) {
			return;
		}

		const target = lockedTarget;
		const landed = hasReachedTarget( target );

		clearLock();

		if ( landed ) {
			keptTarget = target;
			keptTop = target.getBoundingClientRect().top;
			return;
		}

		requestRefresh();
	};

	// A `scrollend` from a scroll that started before the click can arrive while
	// the smooth scroll still runs: only trust it once the target is reached.
	// Otherwise the idle and max-duration timers end the lock.
	const onScrollEnd = () => {
		if ( lockedTarget && hasReachedTarget( lockedTarget ) ) {
			finishClickScroll();
		}
	};

	const lock = ( targetElement ) => {
		clearLock();
		keptTarget = null;
		lockedTarget = targetElement;
		window.addEventListener( 'scrollend', onScrollEnd );
		// Fallbacks: no scroll at all (already at target) or no `scrollend`.
		idleTimer = window.setTimeout(
			finishClickScroll,
			SCROLL_IDLE_DELAY * 2
		);
		maxLockTimer = window.setTimeout(
			finishClickScroll,
			CLICK_LOCK_MAX_DURATION
		);
	};

	const onScroll = () => {
		if ( lockedTarget ) {
			window.clearTimeout( idleTimer );
			idleTimer = window.setTimeout(
				finishClickScroll,
				SCROLL_IDLE_DELAY
			);
			return;
		}

		// Whatever moved the page (wheel, touch, keyboard, scrollbar, fragment
		// link), the kept link is released once its target moves on screen.
		// Scroll anchoring moves the page but not the target: the link stays.
		if (
			keptTarget &&
			Math.abs( keptTarget.getBoundingClientRect().top - keptTop ) >
				ACTIVATION_TOLERANCE
		) {
			keptTarget = null;
		}

		requestRefresh();
	};

	// A user scroll gesture gives control back to the scroll position: it ends
	// a running click scroll. The kept target is handled in onScroll, from the
	// actual movement of the page.
	const onUserScrollIntent = () => {
		if ( ! lockedTarget ) {
			return;
		}

		clearLock();
		requestRefresh();
	};

	window.addEventListener( 'scroll', onScroll, { passive: true } );
	window.addEventListener( 'wheel', onUserScrollIntent, { passive: true } );
	// `touchmove` rather than `touchstart`: a plain tap must not count as a
	// scroll gesture.
	window.addEventListener( 'touchmove', onUserScrollIntent, {
		passive: true,
	} );
	window.addEventListener( 'keydown', ( event ) => {
		// Ignore keys typed in form fields, and Space on buttons (it activates
		// them). Arrow, page, Home and End keys still scroll from a button.
		if (
			! SCROLL_KEYS.includes( event.key ) ||
			event.target.closest?.(
				'input, textarea, select, [contenteditable]'
			) ||
			( event.key === ' ' && event.target.closest?.( 'button' ) )
		) {
			return;
		}

		onUserScrollIntent();
	} );
	const onLayoutChange = () => {
		layoutChanged = true;
		requestRefresh();
	};

	window.addEventListener( 'resize', onLayoutChange );

	// Images, fonts, accordions or late styles can move the anchors without any
	// scroll or resize event. The first notification only reports the initial
	// size, so it is skipped.
	if ( 'ResizeObserver' in window ) {
		let isFirstNotification = true;

		new window.ResizeObserver( () => {
			if ( isFirstNotification ) {
				isFirstNotification = false;
				return;
			}

			onLayoutChange();
		} ).observe( document.body );
	}

	links.forEach( ( link ) => {
		link.addEventListener( 'click', ( event ) => {
			const targetId = ( link.getAttribute( 'href' ) || '' ).slice( 1 );
			const targetElement = document.getElementById( targetId );

			if ( ! targetElement ) {
				return;
			}

			event.preventDefault();

			updateActiveLink( list, links, targetId );
			lock( targetElement );

			targetElement.scrollIntoView( {
				behavior: 'smooth',
				block: 'start',
			} );

			if ( window.history?.pushState ) {
				window.history.pushState( null, '', `#${ targetId }` );
			}
		} );
	} );

	const hashId = window.location.hash.slice( 1 );

	if ( hashId && targets.some( ( { id } ) => id === hashId ) ) {
		updateActiveLink( list, links, hashId );
		return;
	}

	requestRefresh();
};

const init = () => {
	document.querySelectorAll( BLOCK_SELECTOR ).forEach( initAnchorsList );
};

if ( document.readyState === 'loading' ) {
	document.addEventListener( 'DOMContentLoaded', init );
} else {
	init();
}
