# Reader design

The reader is a quiet workspace for deliberate reading. Extend the existing Svelte interface and its tokens rather than importing a landing-page layout or another framework's component system.

## Existing system

- Colors and typography: `packages/web/src/routes/layout.css`. Keep its warm neutral surfaces, single rust accent, Source Sans 3 typography, and both themes.
- Shared controls: `packages/web/src/lib/reader/styles.ts`. Use the existing Bits UI primitives and Phosphor Svelte icons. Standard icon weight is regular; saved/selected collection icons use fill.
- Reader navigation: Subscriptions, Favorites, Later, then Add. Desktop uses the rail; mobile uses bottom navigation with text labels.
- Lists use spacing and subtle separators. Elevation belongs to menus and dialogs. Preserve a readable title/snippet hierarchy without turning every row into a card.
- Source and Post headings precede their controls. `reader-toolbar.svelte` owns the shared search/filter/sort presentation; stores in `reader/` own preferences and behavior.
- Post rows expose one options menu. Read, Favorite, and Later actions share that menu's treatment. Small saved-state indicators may remain visible; use the same icon language in Post details.
- Format dates through `reader/text.ts`. Keep refresh status secondary to the title and expose both success and availability. Show explicit loading, empty, and error states.

## Review UI changes

Run `pnpm test:ui` for interaction contracts and `pnpm ui:review` for screenshots. Open the PNGs in `test-results/`; CI uploads them as `reader-ui-evidence`. Screenshots are review evidence, not an aesthetic pass/fail oracle.

Review Subscriptions, a Source, Favorites, Later, and Post details at 1440px and 390px in light and dark themes. Check menus, focus, filter state, formatted dates, title wrapping, spacing, and overflow. For altered loading/empty/error flows, capture those states too. Compare new controls with adjacent existing controls and inspect a saved toggle in both states. Record the inspected scenarios and any limitations in the PR evidence.

The fixture API is intercepted in `tests/ui/fixtures.ts` and never changes the real database. Browser assertions must scope to the intended region and visible controls; hidden responsive columns and inactive tabs also exist in the DOM.

Use Svelte-aware guidance for this application. Apply visual judgement from design skills while keeping this system's framework, palette, typography, component primitives, and accessibility behavior.
