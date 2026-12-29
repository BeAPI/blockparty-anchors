# Changelog

All notable changes to Blockparty Anchors are documented in this file.

## 1.0.4

- Compute the Anchors List active link from the scroll position: one active link at a time, correct when scrolling up and after clicks.

## 1.0.3

- Add WP-CLI command `migrate-from-anchor-block` to convert legacy `beapi/anchor` and `beapi/anchor-list` blocks to Blockparty Anchors, with `MIGRATION.md` documentation.

## 1.0.2

- Add frontend scroll-spy on the Anchors List block, with an `is-active` state, smooth in-page scrolling, URL hash sync, and sticky position support.

## 1.0.1

- Collect anchors from block theme templates and template parts in document order, including content rendered via `core/post-content`.

## 1.0.0

- Initial release with Anchor and Anchors List blocks, dynamic PHP rendering, theme template overrides, editor synchronization, and French translations.
