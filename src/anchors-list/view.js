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
 * Whether the page is scrolled to its very bottom.
 *
 * @return {boolean} True when no further scrolling down is possible.
 */
const isAtPageBottom = () => {
	const scrollingElement =
		document.scrollingElement || document.documentElement;

	return (
		Math.ceil( window.scrollY + window.innerHeight ) >=
		scrollingElement.scrollHeight - 1
	);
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
	let isLocked = false;
	let idleTimer = null;
	let maxLockTimer = null;

	const refresh = () => {
		frameRequested = false;

		if ( isLocked ) {
			return;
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

	// The clicked target is kept until the user scrolls again, even if it
	// cannot reach the reference line (for instance near the page bottom).
	const unlock = () => {
		isLocked = false;
		window.clearTimeout( idleTimer );
		window.clearTimeout( maxLockTimer );
		window.removeEventListener( 'scrollend', unlock );
	};

	const lock = () => {
		unlock();
		isLocked = true;
		window.addEventListener( 'scrollend', unlock, { once: true } );
		// Fallbacks: no scroll at all (already at target) or no `scrollend`.
		idleTimer = window.setTimeout( unlock, SCROLL_IDLE_DELAY * 2 );
		maxLockTimer = window.setTimeout( unlock, CLICK_LOCK_MAX_DURATION );
	};

	const onScroll = () => {
		if ( isLocked ) {
			window.clearTimeout( idleTimer );
			idleTimer = window.setTimeout( unlock, SCROLL_IDLE_DELAY );
			return;
		}

		requestRefresh();
	};

	// A manual scroll during the smooth scroll gives control back to the user.
	const onUserScrollIntent = () => {
		if ( isLocked ) {
			unlock();
			requestRefresh();
		}
	};

	window.addEventListener( 'scroll', onScroll, { passive: true } );
	window.addEventListener( 'wheel', onUserScrollIntent, { passive: true } );
	window.addEventListener( 'touchstart', onUserScrollIntent, {
		passive: true,
	} );
	window.addEventListener( 'resize', requestRefresh );

	links.forEach( ( link ) => {
		link.addEventListener( 'click', ( event ) => {
			const targetId = ( link.getAttribute( 'href' ) || '' ).slice( 1 );
			const targetElement = document.getElementById( targetId );

			if ( ! targetElement ) {
				return;
			}

			event.preventDefault();

			updateActiveLink( list, links, targetId );
			lock();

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
