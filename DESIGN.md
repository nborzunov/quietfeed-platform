---
name: Media Crawler
description: A quiet workspace for deliberate reading
colors:
  canvas: 'oklch(0.955 0.01 78)'
  reader: 'oklch(0.992 0.006 78)'
  hover: 'oklch(0.97 0.012 78)'
  sunken: 'oklch(0.92 0.015 78)'
  ink: 'oklch(0.22 0.015 270)'
  muted: 'oklch(0.4 0.015 270)'
  faint: 'oklch(0.49 0.01 270)'
  line: 'oklch(0.875 0.012 78)'
  accent: 'oklch(0.47 0.12 45)'
  accent-soft: 'oklch(0.92 0.045 55)'
  danger: 'oklch(0.52 0.2 27)'
  on-danger: 'oklch(0.99 0.005 78)'
  dark-canvas: 'oklch(0.2 0.012 270)'
  dark-reader: 'oklch(0.25 0.012 270)'
  dark-hover: 'oklch(0.31 0.014 270)'
  dark-sunken: 'oklch(0.17 0.01 270)'
  dark-ink: 'oklch(0.95 0.008 78)'
  dark-muted: 'oklch(0.79 0.012 78)'
  dark-faint: 'oklch(0.69 0.01 78)'
  dark-line: 'oklch(0.36 0.012 270)'
  dark-accent: 'oklch(0.77 0.12 54)'
  dark-accent-soft: 'oklch(0.34 0.06 54)'
  dark-danger: 'oklch(0.72 0.16 25)'
  dark-on-danger: 'oklch(0.2 0.012 270)'
typography:
  body:
    fontFamily: 'Source Sans 3 Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1rem'
    fontWeight: 400
    lineHeight: '1.65'
  article:
    fontFamily: 'Source Sans 3 Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.125rem'
    fontWeight: 400
    lineHeight: '1.75'
  title:
    fontFamily: 'Source Sans 3 Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.25rem'
    fontWeight: 700
    lineHeight: '1.4'
  post-title:
    fontFamily: 'Source Sans 3 Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.0625rem'
    fontWeight: 700
    lineHeight: '1.375'
  label:
    fontFamily: 'Source Sans 3 Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 600
    lineHeight: '1.428571'
  metadata:
    fontFamily: 'Source Sans 3 Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 600
    lineHeight: '1.333333'
  headline:
    fontFamily: 'Source Sans 3 Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.5rem'
    fontWeight: 700
    lineHeight: '1.25'
rounded:
  item: '0.5rem'
  control: '0.75rem'
  surface: '1rem'
  dialog: '2rem'
  pill: '2147483647px'
spacing:
  xs: '0.5rem'
  sm: '0.75rem'
  md: '1rem'
  lg: '1.5rem'
  xl: '2rem'
components:
  button-primary:
    backgroundColor: '{colors.ink}'
    textColor: '{colors.canvas}'
    rounded: '{rounded.pill}'
    padding: '0.625rem 1.25rem'
  button-quiet:
    backgroundColor: '{colors.reader}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '0.625rem 1.25rem'
  button-danger:
    backgroundColor: '{colors.danger}'
    textColor: '{colors.on-danger}'
    rounded: '{rounded.pill}'
    padding: '0.625rem 1.25rem'
  button-text:
    textColor: '{colors.muted}'
    padding: '0'
  button-saved:
    backgroundColor: '{colors.accent-soft}'
    textColor: '{colors.accent}'
    rounded: '{rounded.pill}'
  input:
    backgroundColor: '{colors.reader}'
    textColor: '{colors.ink}'
    rounded: '{rounded.surface}'
    padding: '0.75rem 1rem'
  search:
    textColor: '{colors.ink}'
    rounded: '{rounded.control}'
    height: '2.5rem'
  icon-button:
    textColor: '{colors.muted}'
    rounded: '{rounded.control}'
    size: '2.5rem'
  nav-selected:
    backgroundColor: '{colors.accent-soft}'
    textColor: '{colors.accent}'
    rounded: '{rounded.control}'
  source-chip:
    backgroundColor: '{colors.sunken}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '0 0.75rem'
  undo-toast:
    backgroundColor: '{colors.reader}'
    textColor: '{colors.ink}'
    rounded: '{rounded.surface}'
  key-hint:
    textColor: '{colors.canvas}'
    rounded: '{rounded.item}'
  key-hint-surface:
    backgroundColor: '{colors.sunken}'
    textColor: '{colors.ink}'
    rounded: '{rounded.item}'
  topic-row:
    textColor: '{colors.ink}'
    rounded: '{rounded.surface}'
    height: '3rem'
  subscription-row-compact:
    textColor: '{colors.ink}'
    rounded: '{rounded.surface}'
    height: '3.75rem'
---

# Reader design

## Overview

**Creative North Star: "Quiet workspace"**

The reader is a quiet workspace for deliberate reading. Extend the existing Svelte interface and its tokens rather than importing a landing-page layout or another framework's component system. Content leads; navigation, personal marks, and refresh feedback support the reading task.

**Key Characteristics:**

- Warm neutral surfaces, a single rust accent, Source Sans 3, and coordinated light/dark themes.
- A persistent desktop rail and Source column; labeled bottom navigation and one main view at a time on mobile.
- Readable title/snippet hierarchy, quiet list rows, and independent read, Favorite, and Later states.

This document merges the established decisions with the current implementation. Token values above are normative documentation of `packages/web/src/routes/layout.css`; implementation remains in CSS and shared controls, not in a second runtime theme. Update the documentation with intentional source changes. The `.impeccable/design.json` sidecar adds motion, elevation, breakpoints, and isolated component previews; it does not replace application components.

## Colors

### Primary

`accent` is the rust action/selection color; `accent-soft` is its supporting tint for active navigation, saved marks, counts, and scoped feedback. Their dark equivalents preserve the same roles with a lighter accent. Use role names and CSS variables rather than copying literal color values into components.

### Neutral

- `canvas`: warm workspace and Source-column surface; deep neutral workspace in dark mode.
- `reader`: near-paper reading surface and form controls; raised dark reading surface in dark mode.
- `hover`: interactive hover surface.
- `sunken`: inset areas, artwork fallbacks, article code, and Source chips.
- `ink`: primary text and primary-button fill.
- `muted`: secondary text, read titles, and inactive controls.
- `faint`: tertiary text, placeholder text, and scrollbar thumbs.
- `line`: structural borders and dividers. Control borders (fields, quiet buttons, menus) use it at 80%; surface borders and dividers (settings lists, dialogs, list rows, feed items) use 70%.

The frontmatter lists light roles directly and dark overrides with `dark-` prefixes. Runtime components use the same `--color-*` names in both themes. `html.dark` supplies palette overrides, and the document's `color-scheme` meta tag sets the browser's native scheme. Do not reference `dark-*` as new application variables.

**The Semantic Color Rule.** Use the role required by the element and let the theme resolve its value. Do not introduce another accent or independent light/dark palette for a local component.

### Danger

`danger` is reserved for destructive actions, and `on-danger` is the text on a danger fill. In light mode danger is a saturated red with paper text; in dark mode it is a lighter red with ink text. Both pairs, and danger text on reader/canvas, exceed 5:1 contrast. Danger is not a second accent: never use it for selection, emphasis, errors or decoration. The reverse also holds: keep accent visibly apart from danger in both themes. Light accent sits at hue 45 with lower chroma (danger at 27), dark at 54 (danger at 25), so unread counts, Notify bells and focus rings never read as a destructive action.

Text selection uses accent-soft with ink. Prose links use accent and remain underlined, including hover/focus; hover/focus changes their foreground to ink.

## Typography

Source Sans 3 Variable is the shared interface and article family, self-hosted through `@fontsource-variable/source-sans-3`. Monospace is reserved for code and code-entry content. The frontmatter captures recurring implemented roles, including default Tailwind line heights; these are roles rather than a claim that every heading shares a fixed scale.

- **Body:** regular interface copy, with lining numerals.
- **Article:** larger, relaxed prose, with maximum measure of 75ch. Paragraphs, lists, figures, quotations, and code blocks have 1.25em block margins.
- **Headline:** the Post detail title, 1.5rem below 640px and 1.875rem above, weight 700, line height 1.25, and Tailwind tight tracking (-0.025em). It shares a row with the Back icon and wraps without truncation.
- **Title:** Source/Post view headings. Headings precede their controls.
- **Post title:** weight 700 for unread, 600 with muted foreground for read; clamp to two lines in lists.
- **Label / metadata:** compact supporting controls and publication/read/collection context. Metadata uses semibold text and wide tracking (0.025em).

**Reading settings** (`lib/reader/reading-rule.ts`, Settings → Appearance) let a reader set the open Post's body to `--font-serif`, the system serif stack (no font file is loaded), and to five sizes: 1rem, 1.125rem (standard), 1.25rem, 1.375rem and 1.5rem. They are kept per device like the theme and set as `data-reading-font` and `data-reading-size` on `html` before the page paints. Only `.prose` reads them, through `--reading-scale`; headings multiply their size by it, and code and captions are in `em`, so the article keeps its proportions. Headings inside the article stay sans. Menus, lists and the Post's title never change.

Article subheadings use weight 700 and line height 1.3. H2 uses `clamp(1.5rem, 3vw, 1.9rem)` and H3 uses `clamp(1.25rem, 2.5vw, 1.5rem)`; H4 uses the article size. More space precedes headings than follows them. Mobile navigation labels use 0.75rem semibold text with a unit line height. Keep four equal-width targets and visible labels.

## Layout

The signed-in reader fills 100dvh and keeps scrolling inside the active panels. The spacing frontmatter records common reused steps from the existing utility scale, not every one-off measurement. Standard group gaps are 0.5–0.75rem; panel padding is generally 1–1.5rem and grows for the article on wider screens.

- **Below 768px:** one main view plus a 4.5rem bottom-navigation row. Safe-area support adds the bottom inset and at least 0.25rem bottom padding. Subscriptions opens on New posts, whose Back leads to the Subscriptions panel (see Reader flow); opening a Source hides the Subscriptions panel; Post detail replaces the list and provides Back to posts.
- **From 768px (`md`):** a 4.25rem vertical rail, then Source and reading columns. The Source column starts at 19rem; the reading column consumes remaining space.
- **From 1280px (`xl`):** Source column becomes 21rem.
- **From 1536px (`2xl`):** Source column becomes 23rem. Article padding increases from desktop 2rem/2.5rem to 3rem.
- **From 1440px (`wide:`, a theme breakpoint with `3xl:` 1920px and `4xl:` 2400px in `layout.css`): three panes** (owner choice B, PR #48 review, 2026-12-05). The reading column splits into the Post list (24rem; 30rem from 1920px, 34rem from 2400px) and the Post, divided by a line hairline, so the list stays beside the open Post. With no Post open, the Post pane shows the `EmptyState` "Pick a Post to read" / "It opens here, beside the list." When the list itself is empty, the list takes the whole reading column and that pane is left out. Below 1440px the Post replaces the list as before. `tests/ui/layout.spec.ts` checks both.
- **The Post** is one centred column at most 48rem wide (56rem with 18px prose once the article container reaches 80rem), so a wide Post pane has even margins instead of an empty band on the right. At 2560px there are still margins around the article: line length wins over filling the width.
- **From 640px (`sm`):** existing article/dialog padding expands where declared; this does not switch the navigation layout.
- **Toolbar container from 32rem (`@lg`):** the title filter and filter/sort controls share a row. Narrow containers stack them independently of viewport width.

Post rows pair a 3.5rem artwork lane with flexible text and one options button. The lane appears only when at least one Post in the list has artwork (`listHasArtwork` in `reader/media.ts`); a Post without artwork in such a list shows a small faint Kind glyph instead of a filled tile. In mobile collection rows, Source gets its own line; publication dates remain intact. Preserve title/snippet priority and allow deliberate wrapping instead of horizontal overflow.

Dialogs stay within the viewport. Add uses the smaller of 34rem and viewport width minus 1.5rem, with viewport-height scrolling. Confirmation dialogs (Unsubscribe, Delete account) use the smaller of 30rem and viewport width minus 1.5rem. The Subscriptions column keeps its fixed width in every view, including Subscriptions with an empty library (except the first run, which has no column; see First run): a genuinely empty library shows the Subscriptions empty state with Add in the column and hides its unused filters/tabs/sorting, while the desktop Posts pane explains what to do without repeating Add. Favorites and Later use the same split. Filtered-out Subscriptions retain their controls and split layout. A populated library opens on New posts (see Reader flow), which replaces the former Source-selection cue. Add remains available in the Source header and desktop rail/mobile More menu.

## Elevation & Depth

Lists use spacing and subtle separators. Keep normal reading surfaces flat; elevation belongs principally to menus and dialogs. Preserve the incumbent primary-button hover lift, and tooltip shadow as existing component treatments rather than spreading them to list rows.

The sidecar records existing menu, tooltip, and dialog shadows exactly. Focus is a functional indicator, not decorative elevation: the global outline is 3px accent with 3px offset, inset to -3px inside the specified overflow containers. Dropdown content delegates focus presentation to highlighted menu items.

Repeated control transitions use `--duration-control` (300ms) and `--ease-control` (`cubic-bezier(0.22, 1, 0.36, 1)`) from the CSS theme. Callers use `duration-(--duration-control)` and `ease-control`; modal opening reuses the easing while retaining its distinct duration. Leaving motion (modal close, the empty-state exit) uses `--ease-exit` (`cubic-bezier(0.4, 0, 1, 1)`).

Motion is existing state feedback: row rise, loading sweep/breathe, modal transitions, the Kind list slide, and empty-state enter/exit. Reduced motion disables row/loading/Kind/empty-state animations and minimizes modal/transition durations; loading/status meaning remains available as text. Do not add motion merely to decorate a new control.

**Kind switch.** Selecting a Kind tab slides the newly shown Subscriptions list in from the side of that tab (1.25rem, 280ms, `--ease-control`) while it fades in; the rows keep their rise. Direction comes from the tab order All, Posts, Video, Podcast (`.kind-panel`, `--kind-shift` in `source-column.svelte`).

## Shapes

Menu items and segmented-tab triggers use the item radius inside their group, as do the compact toolbar and refresh controls. Shared icon controls and tooltips use the control radius; fields, menus, and Post rows use the surface radius. Pill-shaped primary/quiet actions and Source chips retain their distinct roles. The pill radius records the compiled Tailwind `rounded-full` value; it is a fully rounded shape, not a new hand-authored radius. Dialog shells use the larger dialog radius and an inner radius reduced by their 0.375rem inset.

Keep the article quotation treatment: a narrow accent rule, sunken surface, and rounded trailing corners. It identifies quoted content and is not a selected-list-row pattern. Article images use the surface radius, object-fit contain, and a maximum height of 36rem.

## Components

### Shared presentation helpers

Use `ButtonIcon` from `packages/web/src/lib/components/button-icon.svelte` for the repeated circular glyph inside a primary action. It owns the decorative wrapper and forward hover movement, not the button's action, accessible name, or icon. Pass `animate={false}` for the existing static use. Post detail controls use the shared icon action style directly rather than a decorative circular ButtonIcon wrapper.

```svelte
<button class={primaryButtonClass} onclick={onSubscribe}>
	Subscribe
	<ButtonIcon><PlusIcon size={17} aria-hidden="true" /></ButtonIcon>
</button>
```

Use `TooltipContent` from `packages/web/src/lib/components/tooltip-content.svelte` inside an existing Bits UI `Tooltip.Root`, after its Trigger. It owns the Portal, shared tooltip styling, default top placement, and 8px offset. It accepts `side`, `sideOffset`, and an additive `class` for the existing bottom placement and constrained sign-out content. Root/Trigger semantics and interaction state remain with Bits UI.

```svelte
<Tooltip.Root>
	<Tooltip.Trigger aria-label="Add a subscription" onclick={onAdd}>
		<PlusIcon size={20} aria-hidden="true" />
	</Tooltip.Trigger>
	<TooltipContent side="bottom">Add a subscription</TooltipContent>
</Tooltip.Root>
```

Every tooltip goes through `Tip` (`packages/web/src/lib/components/tip.svelte`), which wraps that Bits UI Tooltip and `TooltipContent` so a control needs no hand-written Root/Trigger pair. The caller renders the trigger in a `trigger` snippet and spreads the given props onto it; `content`, `side` and `class` configure the bubble; timing is app-wide (below), never per tooltip. Never use the native `title` attribute (or an SVG `<title>`) as a tooltip: it is unstyled, mouse-only and unreachable by keyboard. Icon-only controls keep their `aria-label`; `Tip` hides its bubble from assistive technology and drops `aria-describedby`, so the name is not announced twice. Pass `describe` only when the text adds to the name (a reason, an exact time), and `focusable` when the trigger is plain text that keyboard users must be able to reach. Hover opens it for a mouse only, so taps are never blocked; keyboard focus opens it. `title` stays only where it is the accessible name or expansion: `<iframe title>`, `<abbr>`, `<dfn>`, and the document `<title>`.

```svelte
<Tip content="Add a subscription" side="bottom">
	{#snippet trigger({ props })}<button
			{...props}
			aria-label="Add a subscription"
			onclick={onAdd}
		>
			<PlusIcon size={20} aria-hidden="true" />
		</button>{/snippet}
</Tip>
```

#### Tooltips: timing and what goes in them

Owner rule from the review of PR #48 (2026-12-05). Every agent changing UI follows it; `.cursor/rules/tooltips.mdc` repeats it.

**Timing.** The first tooltip opens after **400ms**, so a pointer passing over a list of icons, dates or marks never flashes a bubble on each. Once one has shown, moving to a neighbour opens its tooltip **at once**, until the pointer has been off every trigger for **300ms**; then the next one waits again. This is the one `Tooltip.Provider` in `routes/+layout.svelte`, with the values from `packages/web/src/lib/components/tooltip-timing.ts`. Never set a delay on one tooltip, never add a second provider, and never build a tooltip outside `Tip`: each breaks the warm hand-off between neighbours. `tests/ui/tooltips.spec.ts` checks both halves (first ≥ 350ms, neighbour < 100ms, again ≥ 350ms after a pause).

**Use tooltips to declutter.** A tooltip is where secondary detail goes so rows and headers can stay one quiet line:

- the name of an icon-only control, and its key (`shortcut`);
- the full form of a shortened value: the full date and time behind "19 Nov", the exact number behind "99+";
- the meaning of a small mark (the Favorite and Later marks on a Post row);
- metadata that would add a line to every row (a Subscription's site), or a status line that is rarely read (when the list was last refreshed).

Never put in a tooltip the only copy of something a reader needs to decide or act (errors, the reason an action is disabled when it is not also said nearby), because touch devices never show it. Text moved into a tooltip must stay in the accessible name or description (`describe`), and a plain-text trigger must be `focusable`.

The repeated introduction examples use `introFeatureClass` from the existing shared styles module. That presentation belongs to public introduction content; it is not the Source/Post row pattern.

### Shared actions

Use `packages/web/src/lib/reader/styles.ts` and existing Bits UI primitives. Primary actions use ink on canvas, bold body-size text, pill shape, minimum height 2.75rem, and the documented padding. Hover uses ink at 90% plus the existing soft shadow; press scales to 0.98; disabled actions dim to 45% and suppress pointer interaction.

Quiet actions use reader/ink with a line border at 80%, the same padding/minimum height, hover surface, press scale, and disabled treatment. Saved collection toggles extend the quiet variant with accent-soft fill, accent text, and accent border at 30%; expose `aria-pressed` and use filled heart/clock icons. Copy link (LinkSimple) and Share (ShareNetwork) pass on a Post's original link through `lib/reader/post-link.ts`: icon actions on the open Post, menu items in every Post's options. Share is left out where the device has no share sheet for the link. Icon actions are 2.5rem square, muted, with hover/press feedback on the shared control timing and 40% disabled opacity. Desktop rail icons are 2.75rem square.

**Busy indicator.** `Spinner` (`components/spinner.svelte`) is the one busy indicator: a Phosphor CircleNotch (bold) placed before the label of an action that is waiting, such as the sign-in buttons' "Sending code…" and "Signing in…". It is decorative (the label says what is happening) and turns only when motion is allowed (`motion-safe:animate-spin`); with reduced motion it stays still. Use it only where a wait follows the user's own action, never as a page loader.

Text actions use `textButtonClass` for low-emphasis form recovery such as Change email and Resend code. The bordered quiet variant competes with the submit action in these small forms, so this variant uses underlined muted text without a surface or border. It retains a 2.75rem touch target, semibold small text, ink hover, global keyboard focus, and disabled opacity/pointer behavior. Its owner is `reader/styles.ts`; do not use it for the primary submit action.

**Centered page.** `CenteredPage` (`components/centered-page.svelte`) is the shell for a page outside the reader with one message and its actions: Sign in, the email unsubscribe page, the error route (`+error.svelte`) and a reader or Settings that is on its way (`ReaderWaiting`). It owns the `main` landmark, a single column capped at 24rem centred on the canvas, the muted product-name link home and the title (`h1`); pages pass their content as children.

Sign-in uses a single column capped at 24rem on the canvas, without a card, badge, or decorative glyph. Each step has one primary action. Email entry explains passwordless sign-in; code entry identifies the recipient and groups Change email and Resend code in one wrapping row below submission. Status and errors remain inline and announced. The signed-in state retains the link to Subscriptions.

### Fields and search

General fields use the shared field style: minimum height 3rem, reader surface, line border at 80%, body text, faint placeholder, and surface radius. Focus adds accent border and a 2px accent ring at 25%; disabled fields dim to 55%. The filter above a list is a compact 2.5rem-high control with control radius, sunken fill at 35%, and a leading FunnelSimple icon; it says "Filter …" and matches titles in that list only. The magnifier and the word "Search" belong to global search. Keep accessible labels even where visible placeholders carry short wording.

**Global search (#30).** `/search` uses the reader's two panes: the results column (heading, field, Kind tabs, Source and order menus, count) and the Post beside it. On a phone the Post covers the results and its back action says "Back to results". The page is for reading, so a result behaves like a Post row: an accent line while unread, kept in the list once read, and the shared Post actions on the opened Post.

- **Field.** `SearchField` uses the general field style with an accent magnifier and a clear action, because it is the page's main control, not a toolbar filter.
- **Matched words.** `MarkedText` renders a `<mark>` with accent-soft fill, Tailwind's small radius and bold ink, in titles and excerpts. The text arrives in pieces, never as HTML.
- **Source and order.** `ChoiceMenu` is the toolbar's text menu with radio semantics, for one choice out of a list.
- **Overlay.** `SearchOverlay` opens on `Ctrl/⌘ + K` or the rail's Search, over any page. It uses the shared modal backdrop, enter and exit, dialog radius and dialog shadow on the reader surface, at most 42rem wide and 6rem from the top so results grow downwards. Before typing it is the field alone. It shows up to five one-line results, the chosen one on accent-soft at 65%, then "See all N results, with filters" with an Enter hint that hides while a result is chosen. Focus stays in the field (`combobox` and `listbox`). Phones skip it and go to the page.
- **Overlay to page.** The field glides into the page's field with a view transition (320ms, `--ease-control`) while the rest cross-fades in 220ms. Focus ends in the page's field, or on the Post if one was chosen. With reduced motion, or without view transitions, it switches at once. This is the only view transition in the app.
- **Carry-over.** When a filter doesn't find something, `CarryOver` offers "Search all posts for “battery”": a quiet button in the empty state, and a row after the last match.
- **States.** Skeleton rows while the first results load, "nothing found" with a tip, a line saying results are only similar, "search is down" with Try again and a reminder that filters still work, and a failed next page with its own retry. With Search inside Posts off, the empty state says only titles were searched and links to Settings.
- **Switched off.** Without `searchEnabled` there is no trace of it: navigation, shortcut, carry-over, overlay, Settings row and Help guide.

### Navigation and Kind tabs

Desktop preserves the rail order Subscriptions, Search, Favorites, Later, then Add, with the Notification bell and the avatar-triggered account menu below. Mobile uses five equal-width bottom targets: Subscriptions, Search, Favorites, Later, More (four without Search, where global search is off). The destinations have 24px icons, 12px labels, 56px minimum target height and accent text/filled icons for selection; avoid full-tab pill backgrounds. More uses the account avatar, carries the unread Notification badge, and opens a shared Bits UI menu with the account email, Notifications, Add subscription, Settings, Keyboard shortcuts (only on devices with a fine pointer and hover) and Sign out. Desktop account actions also open from the avatar. Theme controls belong in Settings → Appearance. Add also remains in the Subscriptions header. Desktop selection retains accent-soft fill and hover/focus tooltips. Use `aria-current` for location and preserve safe-area insets.

Kind tabs are All, Posts, Video, Podcast, using Bits UI Tabs. Each has a KindIcon. A Subscription row shows a 14px muted KindIcon after its name only when the row shows real artwork; when the artwork tile is the Kind fallback it already names the Kind. The selected tab uses the reader surface and ink text against a sunken group. Use Phosphor regular icons throughout, with fill for saved/selected collection states. Do not substitute another icon family.

### Reader toolbar, switches, and menus

`reader-toolbar.svelte` owns the presentation of the title filter, the Filters popover and the sort menu; state modules own preference behavior. Sort menus use radio semantics. One sort menu offers explicit complete orders: Newest/Oldest posts, Title A–Z/Z–A, Most/Fewest unread, Newest/Oldest subscriptions, Recently/First favorited, and Newest/Oldest added where relevant. The Subscriptions sort menu starts with **Organized list** (the order from the structure dialog), then a separator and the other orders; see Topics below. The selected label shows the full order. There is no separate direction toggle. Existing saved sort + reverse preferences migrate to equivalent explicit choices, preserving per-user/view order and reversed tie-breakers. Filters use labeled switches with checked state, an accent track when enabled, and an active-filter count. Every filter a list applies has a control in its popover and counts toward that number: Subscription and Topic lists show Unread only, because an unread link such as a new-Posts Notification turns it on and it is kept for that view; New posts (unread Posts only), Favorites and Later ignore it and leave it out. Later adds two selects, Length and Progress; the note under Progress says that it holds videos and episodes only. The visible sort label and filter state must remain understandable without opening the popup.

**Switch.** `ToggleSwitch` (`components/toggle-switch.svelte`) is the one on/off control: `role="switch"`, label left and a 2.5rem × 1.5rem track right (accent when on, line when off, reader-colored thumb), minimum height 2.75rem. Focus is the global ring (3px accent, 3px offset) following the control radius; the switch never sets `outline-none` or its own ring. `size="sm"` (small label) is for dense popovers (reader filters); settings use the default base label. `hideLabel` keeps the label as the accessible name only (per-row switches in a labelled list). `accessibleLabel` gives a short visible label (a per-row "Email") a fuller accessible name.

**Toggles over checkboxes.** Every on/off choice in the app is a `ToggleSwitch`; do not use checkboxes. A choice that is fixed on (in-app delivery) is a disabled switch that is on; a choice masked by another setting (per-item Email while Email is paused) is a disabled switch that keeps its saved state, next to a short note with a link to the setting that controls it. **Disabled switch:** native `disabled` (exposed as disabled to assistive technology, not focusable), muted label, the track at reduced contrast (accent at 35% when on, line at 45% when off), a flat thumb without shadow and no hover change; the not-allowed cursor comes from the global cursor rule (see Do's). Enabled switches darken the track slightly on hover. Do not hand-build another switch.

Menus use the shared surface radius, line border, existing elevation, and viewport-constrained width. Every menu uses `menuClass` and `menuItemClass` (an item that opens a dangerous action uses `dangerMenuItemClass`); do not hand-build a menu surface. Items have minimum height 2.75rem; highlighted items use hover fill and disabled items dim. Post rows expose one options menu. Read, Favorite, and Later actions share that menu's treatment; small saved-state marks stay visible in muted color after the date. Use the same icon language in Post details.

### Post rows and details

Keep readable title/snippet hierarchy without turning every row into a card. Selected rows use accent-soft at 65%; other rows use hover fill. Subscription and Post rows share that treatment: surface radius, no dividers, a 0.25rem gap.

- **Unread Post:** a 3px accent bar on the row's left edge (inset 1rem top and bottom, 0.375rem from the edge, full radius), plus the bold ink title (owner choice over four alternatives in the PR #48 review; the prototype is on branch `nborzunov/prototype/reader-review-48`). Read Posts drop the bar and use the muted semibold title. The words Read/Unread appear only in the link's accessible description.
- **Metadata line:** optional Source, date, then Favorite and Later marks (filled, muted), then how long the Post takes ("8 min", "1 h 20 min"), or "30 min left" in its place once a video or episode is started. An unknown length shows nothing, and neither does a short social Post's. The open Post says its length after the date. No accent on this line; the dot carries unread. The date's tooltip is the full date and time ("Thursday, 19 November 2026 at 08:00"), and the marks' tooltips are "In Favorites" and "Saved for Later". Each is an unfocusable link to the same Post inside the pointer-transparent row body, so a click still opens the Post; screen readers get the same facts from the row's description.
- **Muted Post** (Show muted only): the read treatment, with the speaker-off icon and its reason (“Muted by “giveaway””, “Short”) after the date, in the metadata line's muted color. The open Post repeats it in its metadata line with an underlined Unmute.
- **Snippet:** two lines, capped at the prose measure.
- **Subscription row:** title bold ink while it has unread Posts, semibold muted when caught up. A trailing group, aligned at the row's centre, holds the Notify bell (filled accent) and the unread count, then the options button. The unread count is a **plain accent number** (bold `text-sm`, tabular, `99+` above 99), kept by the owner over four alternatives in the PR #48 review. Rows are **one line** (3.75rem at the top level, 3.25rem nested): the site ("increment.com") is the tooltip of the name, which is an unfocusable link to the same list so a click still opens it. These marks are visual; the row link's name carries the count and Notify state.
- **Row actions:** with a mouse the options button appears on row hover, keyboard focus, the selected row, or while its menu or popover is open (`.reveal-row` / `.reveal-actions` in `layout.css`). Touch screens always show it. It stays in the tab order. Each accessible Post link has a concise description including Source, publication date, read state, and personal marks, while redundant visuals remain decorative.

Post detail puts Back, the wrapping main title and right-aligned actions in one header row. When the article container is at least 36rem wide (`@xl`, so the reading pane of the three-pane layout at 1440px keeps them), show the shared icon Favorite/Later/read/original controls directly, with accessible names and the shared tooltip. In narrower panes, including mobile and split desktop layouts, reuse PostActions as one overflow button beside the title, including Open original, so a long title retains room to wrap. Use 1rem vertical article padding and compact Source/date metadata. Do not add a second action row below the title. Optional original/media content follows. The sanitization boundary remains unchanged. Source chips use the sunken pill variant. Unfollowed/unavailable Source explanations remain visible and accessible, with Subscribe only where possible. Opening a Post does not remove it from Later.

A Short Post (a social account's Post, `short` on the opened Post) has no headline, because its title is only the start of its text: the Source chip and date take the headline's place between Back and the actions, and the title stays as a screen-reader heading. The text, images and quotes follow in the same prose. List rows are unchanged: the title is trimmed to fit the row's two lines and the snippet carries on after it.

Format dates through `reader/text.ts`. Keep refresh status secondary to the title and expose both last success and next availability. Show explicit loading, empty, error, busy, and disabled states. Post-load errors use `LoadError` (the reason in accent text and a quiet Try again); in-flight work disables the relevant actions. Sign-in code entry includes Change email; subscription dialogs explain initial read state and retained history/collections.

### Empty views and navigation

`EmptyState` owns the title, description and optional action snippet; `EmptyIllustration` owns the contextual artwork. Use the media composition for Subscriptions, the open book for Posts, the heart collection for Favorites, the clock for Later, the magnifier for filtered results, and the bell over a card (`notifications`) for an empty Notification feed. All share semantic palette tokens and the same compact illustration frame; pass context explicitly instead of deriving it from copy. Reuse it for an empty New posts list ("You're all caught up"), empty Kind/subscription lists, search/filter results, empty Source/Favorites/Later lists, missing Posts, preview Sources without Posts, and Posts without written content. Illustrations are decorative; each state explains its cause and available recovery in text. Keep errors/retries distinct from empty results.

**First run (#29).** A new reader is guided inline from an empty library to their first opened Post; there is no modal, tour or Skip, and every other view stays available. `lib/onboarding/state.ts` keeps the progress per account and browser. No new variant: the welcome uses `EmptyState`, the primary and quiet buttons and the text link, and the cue uses the `NewPostsBar` fill.

- **Empty library.** `FirstRunWelcome` takes the place of the Subscriptions column and the Posts pane until the first Subscription: one `EmptyState` with the primary **Add a subscription** (full width on mobile), three suggested Sources as quiet buttons, one of each Kind (`lib/onboarding/suggested.ts`), and a Getting started link. No numbered steps: the flow shows what to do instead of listing it. Picking a suggestion opens the Add dialog with that Source found; nothing is followed until Subscribe. A reader who has opened a Post before gets the plain empty states and the column.
- **First Subscription.** Its Post list shows `FirstPostCue` between the title row and the toolbar: "Choose a Post to start", and that new ones arrive unread, here and in New posts. With no Posts yet, the empty list says new ones show up there and offers a quiet **Add another Source**. An empty New posts says that Posts already there start read, and links to the Subscription.
- **End.** Opening a Post from a Subscription added during the first run ends it for good.

**Help.** `/help` lists the guides on the Settings list surface, and `/help/<guide>` is one column at most 42rem wide with body text. It opens from **Help** (Question icon) at the end of the account menu's and mobile More menu's navigation items. Signed in, pages sit in `AppShell`; signed out, they stand alone without account actions. The shortcuts guide shows the reader's current keys through `ShortcutGroups`, shared with the shortcut list dialog. Copy lives in `help.guides` in the catalog. **Integrations** (`/help/integrations`, last in the list) has one page per platform with the same five headings as bullet lists; copy lives in `help.integrations`. A Subscription whose platform keeps only part of the history ends its list with one muted sentence and a link to that page.

**Empty-state motion.** Every illustrated empty state animates its appearance and its disappearance; there are no static empty states. `EmptyState` owns this, so any new empty state gets it by using `EmptyState` (never a bare `EmptyIllustration`):

1. **Enter (multi-step).** The illustration builds in four staged parts, then the copy follows: `ground` (shadow and halo scale up, 0ms), `surface` (cards/book rise, 90ms), `lines` (strokes draw in through `pathLength="1"`; rect lines wipe from the left, 240ms), `accent` (the contextual icon pops with a slight overshoot, 380ms); title, description and action rise from 300ms. The whole sequence settles in under 1s.
2. **Exit.** EmptyState's outro takes the state out of the layout at once (`position: absolute`), so the content replacing it never jumps, and fades it in place (220ms) while the parts retreat in reverse (accent, lines, surface; `--ease-exit`). The element holding an EmptyState is its containing block: `layout.css` positions any parent of `.empty-state` (zero specificity, so a container's own positioning wins), and `tests/ui/motion.spec.ts` checks that every rendered empty state has a positioned parent.
3. **Reduced motion.** No enter animation and a zero-duration exit.

To add a variant, draw it in `empty-illustration.svelte` inside the same four `<g data-part="...">` groups (`ground`, `surface`, `lines`, `accent`; give stroked lines `pathLength="1"`); the CSS in `layout.css` ("Empty states") animates them. The copy's stagger keys on classes (`empty-state-title`, `empty-state-description`, then the action), not on markup order. Place an EmptyState with its `class` prop (e.g. centring in a pane) rather than wrapping it in another element, so its outro owns the whole block that disappears.

Reader links use stable compact `r_` references for URL-shaped Source/Post identifiers, resolved from fresh API data rather than browser-local storage. Collections and existing simple IDs retain their names; legacy full-URL links continue to load. Unknown or ambiguous compact references show an unavailable state rather than selecting another record.

### Notifications and live updates

**Count badge.** `CountBadge` (`components/count-badge.svelte`) is the one count marker: a small accent pill with canvas text and tabular numbers, hidden at 0, `99+` above 99 with the exact count in a tooltip (a parent that already shows the exact count passes `tooltip={false}`). It sits on the Subscriptions nav item (unread Posts), on the bell and on the mobile More item (unread Notifications), ringed with the surface it overlaps. The accessible name of the owning control carries the exact count ("Subscriptions, 4 unread", "Notifications, 2 unread"), so a badge passed `tooltip={false}` is hidden from assistive technology and the count is announced once. Per-Source unread counts in the Subscription list are a plain accent number in the row's trailing group; a filled bell before it marks Notify.

**Bell and feed.** Desktop: the bell sits above the avatar in the rail and opens a popover panel (`feed-bell.svelte`, shared menu surface, 24rem wide, capped by the viewport) with a header (Mark all read, gear to Settings → Notifications), the feed, and one footer link to Digest history. Mobile: the bell is in the Subscriptions header and opens the full `/notifications` page. While a Source, a Post, Favorites or Later is open the Subscriptions header is hidden, so the More item carries the unread badge and its menu starts with a Notifications item (bell icon, count badge) that opens the same page: Notifications stay one tap away without adding a second bell to Source headers, where the bell means Notify. Unread feed rows use a tinted surface, an accent dot and bold titles. A row's icon tile only names its type: Post rows show the Source artwork and Digest rows a Newspaper glyph on the same sunken tile with muted ink, never accent-soft, which would read as unread. Digest history is linked from the feed footer and Settings only; the Subscriptions column has no footer link.

**Pages outside the reader.** `/notifications`, `/digests` and `/digests/[id]` render inside `AppShell` (`components/app-shell.svelte`): the same rail on desktop and bottom bar on mobile as the reader, sharing its `.app-shell` grid (`layout.css`), with no destination marked current. The rail's actions come from `lib/shell/state.ts`: Add opens the reader with `?add=1`, which opens Add a subscription and drops the parameter; Keyboard shortcuts opens Settings → Shortcuts; Sign out signs out and returns to `/`. The page keeps its centred reading-width column and Back action. Mark all read uses the rail bell's dialog, so the page adds none of its own.

**New-Posts bar.** `NewPostsBar` shows "N new Posts · Show" below the refresh status of the open Source when the stream (or the polling fallback) reports Posts the loaded list lacks, and right after a manual refresh finds some, even while the stream is down. It is a full-width control-radius button with accent-soft fill at 70% and accent text, an up arrow, and an underlined Show; it announces politely. New Posts are never inserted into a list being read; choosing the bar reloads the Source. Personal state changes from other tabs and devices (read, Favorite, Later) and unread counts update in place.

**Refresh status.** Refresh is an icon action (ArrowClockwise) among the Post list header actions of a Subscription, before Mark all as read; there is no "Updated …" line. Its tooltip (with `describe`) says what it does or when it is next available, then when the list was last read: "Check for new posts. Updated 7 min ago (19 Nov 2026, 08:53)". While a cooldown runs it stays focusable with `aria-disabled` and is named "Refresh in 4 min". When anyone's refresh of the open Source is running (live event), the icon breathes (not under reduced motion), its tooltip and a polite status say "Refreshing…", and it is disabled. A failed refresh keeps its message in view below the header (`RefreshError`), never only in the tooltip.

### Reader flow: New posts, shortcuts, Topics and media progress

Decided by the owner on 2026-11-28 for #37 (design ticket #38). Every new piece reuses the tokens and shared components above. New variants, each with its reason below: `UndoToast`, `KeyHint` (inverted and surface), the Topic row, the compact Subscription row, the shortcut binding button, the draft tags, the drag markers and the playback bar.

**New posts.** The Post list column opens on **New posts** (unread Posts from all active Subscriptions). Its title row uses the Phosphor Tray icon in the KindIcon slot and the title "New posts". The count ("128 unread Posts") is the title's tooltip (focusable) and a screen-reader line; it shows as a muted line under the title only while a search or filter narrows the list ("3 of 128 unread Posts"); New posts rows show the Source in the metadata line, like collection rows. Opening a Subscription or Topic makes the title its name, with a **Back** icon action (ArrowLeft, "Back to New posts", tooltip key `g then n`) before it, on desktop too.

- **Header control (variant C).** The Subscriptions header holds a Tray `iconButtonClass` action with `CountBadge` ringed like the rail badge, before Add (and, on mobile, after the Notification bell). Its accessible name carries the count ("New posts, 128 unread") and the badge passes `tooltip={false}`; the Tip reads "New posts" with its key. While New posts is open it uses the existing selected icon-action treatment (`aria-current`, accent-soft fill, accent icon). It is always visible. No new variant: the owner chose it over a full-width header row and a compact pill because it reuses IconButton and CountBadge unchanged.
- **Mobile.** Subscriptions in the bottom bar opens New posts first. Its header has Back (to the Subscriptions list, where the control above sits). A Source opened from the list goes Back to the list, as today; the Subscriptions header, and so the control, stays hidden while a Source is open.

**Mark all as read.** A Checks `iconButtonClass` action in the Post list title row of New posts, a Subscription and a Topic, before the Source actions. Tip: "Mark all as read" with `Shift + A`. It is disabled when the list has nothing unread and shows `Spinner` while it works. It is not dangerous: no `ConfirmDialog`, no red. A New posts list with nothing unread uses `EmptyState` with the Posts illustration, "You're all caught up" and "New Posts from your Subscriptions show up here."

**Undo toast (new component `UndoToast`).** No existing component gives transient feedback with an action: the accent status bar reports failures and `NewPostsBar` asks to reload. The toast reuses the menu surface: reader fill, line border at 80%, surface radius and the menu shadow, label text (0.875rem semibold), a muted Checks icon, an **Undo** action in accent bold text (ArrowCounterClockwise, at least 2.5rem high, hover fill) and a dismiss icon action. It sits at the bottom center of the Post list column, at most min(30rem, 100vw − 1.5rem), and above the bottom bar on mobile at full width minus 1.5rem. It stays about 8 seconds (longer while it has hover or focus); a 2px accent line at 55% along its bottom edge shows the time left and is hidden under reduced motion. It is a polite status (`role="status"`) and Undo is in the tab order. Copy: "128 Posts marked as read".

**Key hints (new component `KeyHint`).** No keycap element exists. Every `Tip` on an action with a shortcut ends with its keys: inverted keycaps at least 1.375rem square, item radius, canvas fill at 14% with a canvas border at 30% and canvas text in bold metadata size with tabular numbers, 0.75rem after the label. The surface variant (shortcut list, menus, Settings) uses sunken at 70%, a line border and ink text, because the inverted keycap only reads on the ink tooltip bubble. Chords read "Shift + A", sequences "g then n", ranges "1 to 4". Hints render only where `(hover: hover) and (pointer: fine)` matches; touch devices never show them. Menu items that have a shortcut show the surface KeyHint at their end. The account menu gains **Keyboard shortcuts** (Keyboard icon, key `?`) after Settings.

**Shortcut implementation (#40).** The catalog of actions and default keys is `packages/api/src/domain/shortcuts/shortcutCatalog.ts` (shared with the web client); its header says how a later ticket adds an action. Besides the #37 table, the catalog gives keys to the reader's other navigation: Close the Post (`Esc`, the Back to posts action) and Go to Settings (`g then s`, shown on the account menu's Settings item). With #39's surfaces: Mark all as read is `Shift + A` (its Tip), Back to New posts shows `g then n`, and `j` past the last loaded Post loads the next page. Key hints use the `pointer-fine:` Tailwind variant (`layout.css`) and are visual only: controls announce single keys with `aria-keyshortcuts`, and only the shortcut list reads keys out. Escape first closes an open tooltip or popover, and keys never reach the reader while a dialog or menu is open or a field has focus. A changed default the reader already uses elsewhere leaves that action without a key ("No key") until they choose one.

**Default keys after the PR #48 review (owner decision, 2026-12-05).** Defaults follow the feed readers people already know (Feedly, Inoreader) instead of inventing keys: `j`/`k` Posts, `Shift + J`/`Shift + K` Subscriptions (was `n`/`p`), `m` read, `f` Favorite, `s` Later (was `l`, "save for later"), `v` open the original (was `o`), `Shift + A` mark all read, `r` refresh, `a` add, `/` filter this list, `Ctrl/⌘ + K` search all posts (#30; `mod` in the catalog, and the one shortcut that also works while typing), `?` the list, `1`–`4` Kind tabs, and `g then n/f/l/s` to go to New posts, Favorites, Later and Settings. Rarely used actions have **no default key** (`defaultBinding: null`): Go to Digests, Go to Notifications, Undo Mark all as read, Expand or collapse the Topic, Show Topics and Organize Topics. They stay in Settings → Shortcuts ("No key"), where the reader can give them one; their Reset becomes **Remove the key** ("Changed · no key by default"). The shortcut list leaves out actions without a key and groups left empty.

**Sequence hint.** Pausing 400ms after the first key of a sequence (`g`) shows what can follow: the ink tooltip bubble, fixed at the bottom centre, with "Then press" after the inverted keycap and one row per action (inverted keycap, action name). While it shows the sequence waits for the next key without the one-second limit; Escape or a click closes it and runs nothing. Readers who know the keys finish within 400ms and never see it. Fine pointer only, `aria-hidden` (the shortcut list is the accessible reference).

**Shortcut list dialog.** Bits UI Dialog in the shared shell at min(44rem, 100vw − 1.5rem): title "Keyboard shortcuts", the description "Change them in Settings → Shortcuts." (a link), a close icon action, and the catalog grouped as Move around, Topics, Posts, Playback and Help. Groups sit in two columns from `sm` and one column below. Each row is the action name and its surface KeyHints on a hairline (line at 50%). Group headings are small uppercase muted labels.

**Settings → Shortcuts.** A tab between Appearance and Data, hidden on touch-only devices (no fine pointer with hover); a desktop window of any width keeps it. Rows are `SettingsRow`s in `settingsListClass` lists, one list per group:

- The binding is a button (at least 2.5rem high, control radius, hover fill and line border) showing surface KeyHints. It is a new variant because it shows a value that is edited by pressing keys: a quiet button would read as an action and a text field would invite typing. Click or Enter starts recording: the button takes the field focus treatment (reader fill, accent border, 2px accent ring at 25%) with an accent dot, "Press a key…" and a muted "Esc cancels". One key, two keys within 1 second, or a modifier chord are accepted.
- A key another action uses is refused. The row names that action in accent text with a WarningCircle icon ("l is used by Later. Choose another key."); errors use accent, never danger.
- A changed row shows "Changed · default r" in muted metadata and a Reset icon action (ArrowCounterClockwise, Tip "Reset to r"), which applies without confirmation.
- Each change saves at once, like Appearance; the tab has no save bar.
- **Reset all shortcuts** is the last row, in its own list, with the danger button (ArrowCounterClockwise; nothing is deleted, so no trash icon). It opens `ConfirmDialog`: "Reset all shortcuts?", "The 3 keys you changed go back to their defaults.", quiet "Keep my shortcuts", danger "Reset all".

**Loading older posts.** A Subscription's or a Topic's Post list, in the Newest posts order and without the Unread or Favorites filter (older Posts are read and never Favorites), ends with a "Loading older posts…" row while a Source it shows is still loading its older Posts and the list has no more pages. The row is the list's existing end row: centred in a 4rem row, muted `text-sm`, `Spinner` (16px) before the visible text, with `role="status"`. It reuses the paging row's layout; the text is visible because, unlike the next page, this wait can last a while and the reader asked for it by reaching the end. When it comes into view, that Source's next page jumps ahead of the background queue (`POST /feed/posts/end`), and as each page is stored the list continues below the rows already shown, without reloading or moving the scroll position. The row goes away when nothing is left to load. An otherwise empty list shows the row instead of its empty state. The Source's header keeps the usual refreshing state; the row adds no other label.

**Older posts failed (#58).** Under the same conditions (a Subscription's or a Topic's list, Newest posts, no Unread or Favorites filter, no more pages) and with no title filter typed (a filter keeps its own empty state), the list's end says when loading its older Posts kept failing: "Couldn’t load older posts. Will try again tomorrow." It is its own end row, after "Loading older posts…" when both apply: centred in a 4rem row, muted `text-sm`, no icon and no action, wrapping at prose width. The failure note is `role="status"` because it can appear while the list is open; it is never a toast and never accent, because the reader didn't start the load and has nothing to do: the app tries again the next day from where it stopped, and the note goes away once a page of that retry stores. A Source that loaded its whole history says nothing: there is no cap on older Posts and no notice for it (#77, owner decision 2026-12-10). A Topic's list names its Sources ("Couldn’t load older posts from Practical Engineering and Increment. Will try again tomorrow."), limited to its Kind tab, because without a name the reader couldn't tell which Source is short; the note stays at the end of the Topic's list since that is where older Posts would continue. An otherwise empty list shows the note instead of its empty state.

**Unreachable Source (#99).** A Source is _unreachable_ when it failed so often in a row that the app stopped trying it on its own; only a reader's Refresh tries it again. It uses the two places that already report failures, with no new component. Under the list header, where the last failed check is explained, it says "We couldn’t reach this Source for several days, so we stopped checking it. Refresh to try again." At the list's end, when its older Posts stopped too: "Couldn’t load older posts, so we stopped trying. Refresh to try again." A Topic's list has no Refresh, so there the note names the Sources and says to open the Subscription. Sources the app still retries keep "Will try again tomorrow.", as a row of their own. Copy never promises another try when none is coming.

**Topics in the Subscriptions column.** A Topic's Post list holds the Posts of every Subscription under it, read ones too, like a Subscription's list (owner, 2026-12-08); its count is a Post count and a read Post stays in it. Its empty state is "No posts yet" with "Posts from this Topic's Subscriptions show up here." The header holds the New posts control and Add (on mobile the Notification bell stays there too). **Organize Subscriptions…** (TreeStructure, KeyHint for `topics.organize`; no default key) is a menu item in the Subscriptions sort menu, directly under Organized list and before the separator, so it sits beside the order it edits and the menu never scrolls it out of view. It was a header icon action until the 2026-12-06 critique, which counted nine controls above the first row; it is rarely used, so it moved out of the header.

- **Topic row (new variant).** A Topic has no artwork, and a 4.5rem Subscription-sized row makes a nested tree too tall. It is a 3rem row with the surface radius, the hover fill and the selected fill (accent-soft at 65%): a chevron button (CaretRight/CaretDown, 2.5rem × 2.75rem inside the 3rem row, item radius like the menu items and tab triggers it sits among, rather than the control radius of a free-standing icon action, muted, `aria-expanded`, "Expand Tech"/"Collapse Tech"; no default key), a Folder/FolderOpen glyph (18px, muted) and the name, which opens the Topic's Post list. The name is bold ink while anything under it is unread and semibold muted when caught up. The trailing group shows the unread total of everything under the Topic as the same accent number as Subscriptions, then the options button with the usual reveal rules.
- **Compact Subscription row (new variant).** Inside a Topic, Subscription rows use a 3.75rem row with 2.5rem artwork, so deep levels stay readable in the 19–23rem column; Subscriptions at the root keep the full row. Each level indents 1rem (`space-md`). Topics sort above Subscriptions in each level.
- **Flat list.** With Show Topics off, a Subscription in a Topic gets a second line with its path (14px Folder icon and "Tech › Programming"); it is structure the reader needs to tell rows apart, so it is not moved into a tooltip. Root Subscriptions stay one line.
- **Show Topics** is a `ToggleSwitch` (`size="sm"`) in the Filters popover, labeled "Show Topics" (it shows its KeyHint only when the reader gave the action a key). In flat mode the sort menu's **Organized list** is disabled with the description "Turn on Show Topics to use it". If it was the active sort, turning Show Topics off switches the visible sort label to "Newest posts"; turning Show Topics on again leaves the sort where it is.
- **Row menus** use `menuClass`/`menuItemClass`. Topic: New Topic inside (FolderPlus), Rename (PencilSimple), Move to… (submenu), Edit structure… (TreeStructure; no default key), a separator, then **Delete Topic** (`dangerMenuItemClass`, Trash), which opens `ConfirmDialog`: "Delete the Topic “Tech”?", "Its 2 Topics and 1 Subscription move up one level. You stay subscribed to every Source. You can't undo this.", quiet "Keep Topic", danger "Delete Topic" with the trash icon. The Subscription menu gains **Move to…**: a submenu of radio items with "No Topic" first, the Topics indented by level, the current place checked, then "New Topic…".
- **Rename and New Topic** edit the name in place with the field focus treatment inside the row; Enter saves, Esc cancels.
- **Move to… at narrow widths.** Up to 30rem, the submenu opens above or below the trigger to keep the existing menu width and choices inside the viewport. Wider layouts keep the side-by-side menu.
- **Drag and drop** in the column: the dragged row lifts on the reader surface with the menu shadow (an overlay, so list rows stay flat); dropping into a Topic tints it accent-soft at 65% with a 2px inset accent ring; between rows a 2px accent line with a small ring marks the place, indented to the target level. These markers are new because no list in the app could be reordered before; they reuse the accent, accent-soft and menu-shadow roles.

**Structure dialog.** Opened from Organize Subscriptions… or a Topic's Edit structure… (with that Topic selected, accent-soft at 65%). Bits UI Dialog in the shared shell at min(40rem, 100vw − 1.5rem): title "Organize Subscriptions", the description "Drag to move, or use a row's menu. Changes apply when you save.", a close icon action and a quiet New Topic action (FolderPlus).

- The tree (`role="tree"`) sits on the canvas surface with a line border at 70% and the surface radius. Rows are at least 2.75rem with the item radius: a faint DotsSixVertical grip, the chevron, the Folder glyph or 1.75rem artwork, the name and an options icon action (Rename, Move to…, Delete), so every change also works without dragging. Delete uses `dangerMenuItemClass` with Trash, as in the column; it only drafts the deletion (Restore takes it back) and the confirmation comes at Save. Drag states match the column. On touch, press and hold a row to drag it.
- Dialog row menus also offer **Move up** and **Move down** (ArrowUp/ArrowDown), the keyboard equivalent of reordering by drag. They are disabled at the ends of a level. Press-and-hold works in the Subscriptions column and in the structure dialog. Both use the same lifted row preview.
- Changed rows carry a small accent metadata tag: "New", "Renamed" or "Moved" (new: a draft needs to show what Save will change, in text rather than color alone). Topics deleted in the draft leave the tree and are listed under "To be deleted on Save" on sunken rows at 45%, struck through, each with a Restore text action.
- The footer shows "6 unsaved changes" in muted text, a quiet Cancel and Save (disabled until something changes); on mobile the two actions share the width. Save is the primary button, and it becomes the danger button while the draft deletes Topics, because it then opens a dangerous confirmation (Dangerous Action Rule 2).
- Cancel, the close action or Esc with changes opens `ConfirmDialog` "Discard unsaved changes?" (quiet Keep editing, primary Discard changes; not dangerous, as in Settings). Save with deleted Topics opens `ConfirmDialog` "Delete 2 Topics?" naming them ("Saving deletes “Old reads” and “Archive”. What they contain moves up one level. You stay subscribed to every Source. You can't undo this."), quiet Keep editing and danger "Delete and save" with the trash icon.

**Playback progress.** A new variant, because no list row showed partial progress before. Video and Podcast Post rows with a saved position show a 3px pill bar over the bottom of the artwork tile (inset 0.25rem, track canvas at 60%, fill accent), and the metadata line adds the time left ("24 min left"), so the meaning is never color alone. A row without an artwork tile shows the bar under the metadata line instead (7rem, line at 80% track). The bar is decorative; the Post link's description carries the time left. Posts of the Posts Kind (articles) never show it. The bar shows while the saved position is below about 90%; from there the Post is read and the bar is hidden. A Post marked read earlier with `m` keeps its bar, because its position is kept.

**Player keys (#42).** The embedded players have their own buttons, so their keys have no Tip to sit in. Under the player, at the end, a small faint Keyboard icon (focusable, named "Player keys") holds them in its tooltip: "Space: play or pause. ← and →: back or forward 10 seconds", with the current keys (DESIGN.md → Tooltips). It renders only with a fine pointer, and only once the provider's API answered (a blocked script keeps the plain embed and no icon). `Space` plays and pauses while the reader has focus (a click in the open Post, or nothing focused); on a button or link it keeps its own meaning. `←` / `→` move 10 seconds unless focus is on a control that uses the arrows itself.

**Episode player (`episode-player.svelte`, #157).** An RSS podcast's episode has no provider player to embed, so the app draws its own: a sunken panel (surface radius, `line` border at 70%) with back 15 seconds, play or pause (a 3rem ink circle, the only filled control), ahead 30 seconds, the place and length ("4:05 of 1:02:03", tabular numbers) and the Speed menu (`ChoiceMenu`), over a full-width range slider in the accent. While the audio starts, the play button holds a `Spinner`. A file that can't play adds one muted line, "Couldn't play this episode.", with Try again and Open original as text buttons; nothing turns red. The player keys work before the first play.

### Dangerous actions

**The Dangerous Action Rule.** An action is dangerous when it deletes or removes something from the user's account: deleting the account, unsubscribing from a Source, and any future delete, remove, reset or revoke action. This holds even when the thing can be added back later. Every dangerous action:

1. Asks for confirmation in `ConfirmDialog` first. The title names the consequence as a question, the description says what is lost and whether it can be undone, a quiet keep action cancels, and the final action repeats the verb. Irreversible erasure additionally asks the user to type an identifying value (Delete account uses the account email).
2. Uses red. Buttons that perform or open a dangerous action use `dangerButtonClass` (`button-danger`). A menu item that opens one uses `text-danger`. The trash icon accompanies delete and unsubscribe verbs.

Toggles that the same control undoes in one click (read, Favorite, Later), Sign out and navigation are not dangerous and never use danger styling. When adding an action, decide whether it is dangerous and record the decision in the issue.

**Recorded decisions (Digests and notifications, #16).** "Stop emails" on the email unsubscribe page (`routes/unsubscribe`) is **not** dangerous: despite the email-standard word "unsubscribe", it does not remove a Subscription; it unchecks one saved Email choice (a Source's Email, or Digest Email) that one toggle in Settings → Notifications turns back on. It keeps its confirmation screen and uses the primary button, never `ConfirmDialog` or red. **Turn off all** in Settings → Notifications **is** dangerous: it removes Notify from every Subscription at once and can only be restored one Subscription at a time, so it uses `ConfirmDialog` and `dangerButtonClass`.

**Recorded decisions (Push, #17).** **Remove** beside another browser **is** dangerous: that browser stops getting notifications and can only be registered again from it, so it uses `ConfirmDialog` and `dangerButtonClass`. The **This browser** switch is not: the same control turns it back on.

**Recorded decisions (Reader flow, #37/#38).** **Reset all shortcuts** is dangerous (it removes every key the reader set), so it uses `ConfirmDialog` and `dangerButtonClass`; resetting one row is an owner-approved exception recorded in #37 §5 ("Reset for one row needs no confirmation"): the owner approved it because it restores a single default and removes nothing else, so it applies at once without danger styling. **Delete Topic** is dangerous from the row menu, and **Save** in the structure dialog is dangerous when the draft deletes Topics: both confirm and name the Topics, even though their contents move up a level and no Subscription is removed. **Mark all as read** is not dangerous (the Undo toast reverses it) and **Discard unsaved changes** in the structure dialog follows the Settings rule (primary, not red).

### Dialogs and feedback

Use Bits UI Dialog for focus management, accessible title/description, and close/cancel paths. Overlay uses ink at 35% with the existing background blur. Add subscription is one form. The link field stays editable throughout; the Source found appears under it with Subscribe beside its name (full width under it on mobile), up to three Posts and the read/history guidance. On mobile the dialog sits at the top, so the keyboard doesn't cover the action. **Only a paste checks the link by itself**; typing and editing never do, and Continue checks on request. A paste is cleaned first (`cleanLink`: a dot, comma, bracket or words around the link). When the cleaned link leads nowhere, it is tried as written and up to its first space (`linkCandidates`); if nothing works, the first answer is shown. A failed check nobody asked for is a small muted note, without an alert or error colour, and the cursor stays in the field; a failed Continue or Subscribe is an error. Editing drops the Source found and any check under way. Enter in the field leads to Subscribe but never subscribes. Failures can be retried. Closing drops a check under way; while a Subscription is being saved (at most 30 seconds) the dialog stays. No subscription is created before a successful preview and a press on Subscribe. Scoped errors/status messages stay near the affected content and use semantic announcement roles.

`ConfirmDialog` owns the shell for confirming a consequential action: title, description, form submission and the shared shell geometry. Unsubscribe and Delete account pass their own actions as children: a quiet keep action and a primary action with the trash icon. Delete account also requires the account email to be typed before its primary action is enabled; it shows its errors inline and keeps the dialog open so the action can be retried.

**Dialogs keep their content while closing.** A modal stays on screen for its 180ms close animation (`modal-panel-out`), so it must keep showing what it showed while open until it leaves. Clear the state behind it when it opens, never as it closes. When `open` is derived from data that closing clears (`open={draft !== null}`, `open={deleting !== null}`), read the body through `keepWhileClosing` (`components/keep-while-closing.svelte.ts`). Otherwise the dialog flashes an empty tree, a blank title ("Delete the Topic “”?") or a cleared field as it fades. `watchDialogClosing` (`tests/ui/closing.ts`) checks this in browser tests: Organize Subscriptions, the Topic delete confirm and Delete account each have one.

### Forms, writes and feedback

Five rules for how the app answers what a person does. Check each whenever you add a field, a write, a form, a list or a page; `.cursor/rules/forms-and-feedback.mdc` and AGENTS.md repeat them in short.

**Pasting works like typing.** Every text field accepts pasted text, with the whitespace, line breaks and extra words a copy brings, and ends up as if the value had been typed. Normalise in the state setter (trim a link or name; keep the digits of a sign-in code, at most six, so "Code: 482 913" becomes `482913`), never with `maxlength` or a keydown filter: the browser applies `maxlength` to a paste before the app sees it and cuts it short. A component that drops a character it ignores writes the normalised value back to the field. Browser tests paste with `paste()` (`tests/ui/clipboard.ts`), which goes through the real clipboard; `fill()` sets the value directly and hides these bugs. `tests/ui/paste.spec.ts` covers the sign-in email and code, the subscription link and search.

**Writes are confirmed in proportion.** Deleting or removing something, and any bulk change that can't be undone (Mark all Notifications read), opens `ConfirmDialog` first: the title asks the consequence as a question, a quiet keep action cancels, the final action repeats the verb (dangerous ones use the danger button, see Dangerous actions). A reversible bulk change may offer Undo in a toast instead of asking (Mark all as read). Adding a Subscription is confirmed by its Review step, and Settings tabs by their Save bar. A single reversible change (read, Favorite, Later, Notify, a key, a Topic move) applies at once, and its control shows the new state.

**Closing a form by accident asks first.** When something is typed or changed, Escape, a click on the overlay, × and leaving the page open "Discard unsaved changes?" (quiet Keep editing, primary Discard changes; not a dangerous action). Keep editing returns to the form as it was; with nothing typed, closing just closes. Add a subscription, Organize Subscriptions and the Settings tabs follow this; a Topic name field saves on blur, so a click elsewhere loses nothing, and its Escape is a deliberate cancel.

**Back returns where you were.** Back and Forward bring every list and article back to where it was scrolled. SvelteKit restores only the window, and the reader scrolls inside its panes (the Subscriptions column, the Post list, the open Post), so a page with such panes exports `snapshot` from `scrollMemory` (`lib/navigation/scroll-memory.ts`) and calls `freeze` and `resume` in `beforeNavigate` and `afterNavigate`. Positions are recorded while scrolling, because the reader swaps a list for its loading state before SvelteKit asks; restoring waits for the content and stops as soon as the person scrolls. `tests/ui/feedback.spec.ts` covers another list, another page and the browser's Back.

**Toasts: every write answers.** `toasts.success` and `toasts.error` (`lib/toasts/toasts.ts`), shown by `ToastRegion` in the root layout: bottom right on desktop, above the bottom navigation on mobile, at most three, a success for 4s and an error for 8s, held while hovered or focused, with Dismiss. A success toast that can be undone carries Undo (`toasts.success(message, { undo })`) and stays 8s: a new Mute rule and Hide Shorts, which mute unread Posts at once. A success toast has the muted check, an error the accent warning (danger stays for destructive actions); two live regions announce them, errors assertively. A failed write is a toast unless the person is still in the open form, dialog or panel where they acted, which shows the reason inline beside the action so it can be retried (Add a subscription, Organize, the confirms, Settings' Save bar, the shortcut row). A successful write is a toast when its result isn't visible where they acted: a dialog closed (Subscribed to …, Topics saved, Notify off for every Subscription, shortcuts reset), the item left the screen (Unsubscribed from …, Deleted the Topic …), or it ran in the background (… is up to date). When the control itself shows the new state, as a filled heart or a read row does, there is no success toast. Mark all as read keeps its Undo toast. Inline status lines only state conditions (a Topic load failure), never an action's outcome. Copy lives in `m.toast`.

## Do's and Don'ts

**The Existing System Rule.** Reuse current tokens, shared controls, component states, and icon conventions before introducing a new variant. Domain rules stay in API domain modules; client workflows/preferences stay in state modules or containers, with presentation receiving state and callbacks.

### Do

- Preserve warm neutrals, the single accent (danger is reserved for dangerous actions), Source Sans 3, and both themes.
- Keep Source and Post headings before their controls, and use established Source, Kind, Post, Subscription, Favorite, and Later vocabulary.
- Preserve independent collection/read states and expose their meanings to assistive technology.
- Use subtle separators and typography to organize lists; reserve the dominant hierarchy for content.
- Extend the existing Svelte/Bits UI system and verify neighboring controls together.
- Never set a cursor per component. The global base rule in `layout.css` gives every interactive element (links, buttons, summary, select, `label[for]`, checkbox/radio/range/file/color/submit inputs, and `switch`, `tab`, `menuitem`, `option`, `checkbox`, `radio` roles) `cursor: pointer`, and disabled or `aria-disabled` ones `not-allowed`. Text inputs keep the text cursor. `tests/ui/cursor.spec.ts` enforces it.
- Confirm every dangerous action in `ConfirmDialog` and make its buttons red with `dangerButtonClass` (see Dangerous actions).

### Don't

- Import a landing-page layout or another framework's component system into the reader.
- Add local palettes, fonts, or icon sets that compete with the shared system.
- Turn every list row into an elevated card or spread dialog elevation to ordinary reading surfaces.
- Rely on color/icon shape alone for selected state, collection meaning, errors, or control names.
- Treat passing typechecks, detector results, or screenshots as proof of visual quality.

### Review UI changes

Run `pnpm test:ui` for interaction contracts and `pnpm ui:review` for screenshots. Use each visual run’s `test-results/review-*/index.json` to locate its PNGs and HTML report; normal interaction evidence stays in `test-results/interaction/`. CI uploads evidence as `reader-ui-evidence`. Screenshots are review evidence, not an aesthetic pass/fail oracle.

Review Subscriptions, a Source, Favorites, Later, and Post details at 1440px and 390px in light and dark themes. Check menus, focus, filter state, formatted dates, title wrapping, spacing, and overflow. For altered loading/empty/error flows, capture those states too. Compare new controls with adjacent existing controls and inspect a saved toggle in both states. Record the inspected scenarios and any limitations in the PR evidence.

The fixture API is intercepted in `tests/ui/fixtures.ts` and never changes the real database. Browser assertions must scope to the intended region and visible controls; hidden responsive columns and inactive tabs also exist in the DOM.

Use Svelte-aware guidance for this application. Apply visual judgement from design skills while keeping this system's framework, palette, typography, component primitives, and accessibility behavior.

## Settings

Settings is available from the avatar account menu on desktop and mobile More menu. The page uses a centered reading-width column, shared Back icon action and shared fields. General, Notifications, Muting, Appearance, Shortcuts, Data and Account use Bits UI tabs with keyboard navigation (Notifications, Muting, Data and Account appear only when signed in; Shortcuts is hidden on touch-only devices, see Reader flow above). Below the `sm` breakpoint, tabs use tighter horizontal padding and wrap onto a second row rather than scroll, so no tab is ever hidden off-edge at 390px; the selected tab uses the reader surface and ink, matching existing Kind selection roles. General offers English as the sole supported language. Appearance offers System, Light and Dark. System is the default and follows OS changes; choosing it removes the saved override. Explicit Light/Dark preferences persist in this browser. Each tab shows its settings as `SettingsRow`s inside a reader-surface list with the surface radius and hairline dividers, not as a form grid. A row has a title, its control and, only when the title is not self-explanatory (exports, account deletion), a short description. Fields use the title as their label, and a description, when present, is the control's accessible description. Actions are quiet buttons whose icon and verb name the outcome, except dangerous actions, which use the danger button (see Dangerous actions). General (time zone) and Notifications edit a draft and end with a sticky save bar: a status line (unsaved, saving, saved, or what failed: "Your changes weren't saved" when every write failed, "Some changes weren't saved" when only some did, followed by each distinct reason once, the most actionable first), a quiet Discard and a primary Save changes, both disabled until something changes. Save sends only the tab's changes, each to its own endpoint; what succeeds is kept, what fails stays unsaved with the reason, and the next Save retries only that. Drafts belong to the page, so switching Settings tabs keeps them and never asks. Leaving the page in-app with unsaved changes opens `ConfirmDialog` ("Discard unsaved changes?", quiet Keep editing, primary Discard changes; not a dangerous action), and Discard changes drops the drafts of every tab. The app's own forced leaves (the session ended, the account was deleted) skip it; closing or reloading the browser tab uses the browser's own prompt. Appearance applies at once (a per-browser preview), and the reader's Notify popover applies each change at once. The browser time zone is saved silently the first time an account has none; it is a default, not an edit. In Notifications, the Channels section holds the global Email and Push switches (Push only where the server has it), the Digest section ends with "How to notify" (in the app, always; by push; by email) and Digest history, and Subscriptions ends with the dangerous Turn off all row, which applies at once after its confirmation. Push also belongs to a browser: turning it on asks for the browser's permission and registers this browser at once, while the account's switch waits for Save like Email; if permission is refused the switch stays off and the row says how to unblock. "This browser" and Remove for the other browsers (listed as "Firefox on Android") apply at once. While the Notifications tab has unsaved changes, Turn off all is disabled with the hint "Save or discard your changes first.", so it never drops a draft. Data offers Download OPML (active subscriptions) and Download JSON (all account data). After Download OPML, the row's note names the Sources the file holds as links because they have no feed another reader can follow; it says nothing when every Source has one. Account shows the email, then a separate list with Delete account (trash icon), which opens the Delete account confirmation. After deletion the client returns to Sign in. On mobile, controls stack below their description at full width. Keep descriptions to one short phrase (a few words); the dialog or control carries the details. Delete account and Turn off all use the danger button (see Dangerous actions). Settings lists share `settingsListClass` (`reader/styles.ts`).

Interface copy, interpolated labels and relative-time/count messages belong in `packages/web/src/lib/i18n/en.ts`; use the catalog rather than adding inline English strings. The English formatting locale is explicit. Source-provided content remains external content.

**Muting** lists the Mute rules in one surface with the phrase as the title and one line of details (where it looks, its scope, its end, how many Posts it muted); each row has an options menu, and Delete opens `ConfirmDialog`. The rule form is one dialog in the root layout (`muting/mute-rule-dialog.svelte`), opened from here and from “Mute posts like this…” in the menus of Posts and Subscriptions.

**Settings during an outage.** While the account can't be read yet, Settings shows the same calm wait as the reader (`ReaderWaiting`: "Waiting for Media Crawler") under the connection banner, never the signed-out tab set.

**Failures.** The client never shows the API's `message` or a status code. `lib/api-failure.ts` maps each failure (the API's `error` code, else its status) to `messages.errors` copy that says what happened and what to do. Where it appears: a form's own failure (sign-in, Add subscription, Delete account, Settings save) stays inline under the form; a failed load is a `LoadError` in the pane that failed; a failed action in the reader is the accent status bar above the panes; an account that can't be read is the `ConnectionBanner` across the top (offline, unreachable, unavailable, busy (429) or refused, with Try again). Its Try again is the shared quiet button. While the banner shows, the shell retries by itself (`lib/auth/reconnect.ts`): after 2s, 5s, 10s, 20s, then every 30s (at least as long as a 429 asks), and at once when the window regains focus or the browser is back online, except while a 429 asked to wait. A failed retry keeps the loop going. A 401 `signed-out` (or a 401 without a code) is not an error: the app returns to Sign in, which says the session ended. For the account (`/auth/me`), a 401 or 403 means signed out. A network fault or a 5xx is retried once, and a reader the API already confirmed stays signed in through it (a 5xx shows no banner; the panes' own loads offer Try again). A 429, 404 or other 4xx is not a fault: the account isn't shown, the waiting page and banner appear, and the session is kept. Every confirmed account replaces the last one, and tabs tell each other when the account changes (sign-in, sign-out, deletion; a BroadcastChannel, else `storage` events), so a tab never shows an account another tab replaced. Settings is keyed on the account: a different account (after an outage or another tab's sign-in) gets a fresh Settings with its own email and settings, and the old drafts are dropped, never saved to it. With no confirmed account yet, the reader shows a quiet “Waiting for Media Crawler” page under the banner (`unavailable` for a failing API), never the signed-out intro. Unknown pages and crashes use the error route (`+error.svelte`): a title, one sentence, Go to subscriptions and, for crashes, Try again. Accent marks these states; `danger` stays reserved for destructive actions.
