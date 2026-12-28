export const fieldClass =
	'min-h-12 w-full rounded-2xl border border-line/80 bg-reader px-4 py-3 text-base text-ink shadow-none outline-none transition-[border-color,box-shadow,background-color] duration-(--duration-control) ease-control placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:opacity-55'

/** A name edited in place inside a list row (Topic Rename, New Topic): the field focus treatment, row-sized. */
export const compactFieldClass =
	'h-9 min-w-0 flex-1 rounded-lg border border-accent bg-reader px-2.5 text-sm font-semibold text-ink shadow-none outline-none ring-2 ring-accent/25'

export const primaryButtonClass =
	'group inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 py-2.5 text-base font-bold text-canvas transition-[background-color,box-shadow,transform] duration-(--duration-control) ease-control hover:bg-ink/90 hover:shadow-[0_10px_24px_-16px_rgba(24,24,27,0.55)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45'

/** Dangerous (destructive) actions only; see DESIGN.md "Dangerous actions". Always paired with ConfirmDialog. */
export const dangerButtonClass =
	'group inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-danger px-5 py-2.5 text-base font-bold text-on-danger transition-[background-color,box-shadow,transform] duration-(--duration-control) ease-control hover:bg-danger/90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45'

export const quietButtonClass =
	'group inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line/80 bg-reader px-5 py-2.5 text-base font-bold text-ink transition-[background-color,box-shadow,transform] duration-(--duration-control) ease-control hover:bg-hover active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45'

/**
 * The shared dialog shell (DESIGN.md "Dialogs and feedback"): a centred canvas
 * panel with the surface radius and the dialog shadow around a reader body.
 * Each dialog adds its width (and scrolling) to the panel and padding to the body.
 */
export const dialogPanelClass =
	'modal-panel fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-1.5rem)] -translate-x-1/2 -translate-y-1/2 rounded-[2rem] border border-line/70 bg-canvas p-1.5 shadow-[0_28px_72px_-34px_rgba(24,24,27,0.42)] outline-none'

/**
 * The global search overlay: near the top, so results grow downwards, on the reader surface.
 * It keeps the dialog's radius and shadow.
 */
export const overlayPanelClass =
	'fixed inset-x-3 top-24 z-50 mx-auto flex max-h-3/4 max-w-2xl flex-col overflow-hidden rounded-[2rem] border border-line/70 bg-reader shadow-[0_28px_72px_-34px_rgba(24,24,27,0.42)] outline-none'

export const dialogBodyClass = 'rounded-[calc(2rem-0.375rem)] bg-reader'

export const tooltipClass =
	'z-50 rounded-xl bg-ink px-3 py-2 text-sm font-semibold text-canvas shadow-[0_12px_32px_-18px_rgba(24,24,27,0.6)]'

export const iconButtonClass =
	'inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-95 disabled:opacity-40'

export const menuClass =
	'z-50 min-w-56 max-w-[calc(100vw-2rem)] rounded-2xl border border-line/80 bg-reader p-1.5 text-sm shadow-[0_16px_48px_-16px_rgba(24,24,27,0.22)] outline-none'

/** Undo in a toast. */
export const undoButtonClass =
	'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-accent transition-colors duration-(--duration-control) ease-control hover:bg-hover'

/** Transient feedback with an action (Undo toast): the menu surface, at the menu's elevation. */
export const toastClass =
	'rounded-2xl border border-line/80 bg-reader text-ink shadow-[0_16px_48px_-16px_rgba(24,24,27,0.22)]'

const menuItemBase =
	'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 font-semibold outline-none data-highlighted:bg-hover data-disabled:pointer-events-none data-disabled:opacity-40'

export const menuItemClass = `${menuItemBase} text-ink`

/** A menu item that opens a dangerous action's ConfirmDialog (DESIGN.md "Dangerous actions"). */
export const dangerMenuItemClass = `${menuItemBase} text-danger`

/** Matching introductory media examples; not the reader's Source/Post rows. */
export const introFeatureClass =
	'flex items-center gap-4 rounded-2xl bg-reader p-4 shadow-[0_12px_32px_-28px_rgba(24,24,27,0.35)]'

/** Low-emphasis recovery actions beside a form's primary action. */
export const textButtonClass =
	'inline-flex min-h-11 items-center text-sm font-semibold text-muted underline underline-offset-4 transition-colors duration-(--duration-control) ease-control hover:text-ink disabled:pointer-events-none disabled:opacity-45'

/** Selected-state treatment of segmented Tabs triggers (Kind tabs, Digest All/Unread) on a sunken group. */
export const segmentTabClass =
	'text-muted transition-[background-color,color,box-shadow,transform] duration-(--duration-control) ease-control hover:text-ink active:scale-[0.99] data-[state=active]:bg-reader data-[state=active]:text-ink data-[state=active]:shadow-[0_8px_20px_-14px_rgba(24,24,27,0.32)]'

/** A Settings list: rows on the reader surface with hairline dividers (DESIGN.md "Settings"). */
export const settingsListClass =
	'divide-y divide-line/70 rounded-2xl border border-line/70 bg-reader'
