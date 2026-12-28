/*
 * Keyboard shortcuts: the catalog of actions, their default keys and the rules
 * for changing them. This file has no imports: the web client runs the same
 * file (`packages/web/src/lib/shortcuts/`) to show keys and refuse conflicts
 * before the API answers, and `rules.shared.test.ts` keeps it import-free.
 *
 * ## Adding an action (later tickets)
 *
 * 1. Add one entry to `SHORTCUT_ACTIONS` below: a stable `id` (it is stored on
 *    accounts, so never rename one), its `group` and its `defaultBinding`. The
 *    default must not conflict with another default; the catalog test checks it.
 *    Give a rarely used action `defaultBinding: null` (no key by default).
 *    Dangerous actions (anything that deletes or removes, see DESIGN.md) never
 *    get an entry.
 * 2. Name it in `packages/web/src/lib/i18n/en.ts` under `shortcuts.actions`
 *    (the type requires a name for every id).
 * 3. Show the key: pass the id to the action's tooltip, `<Tip shortcut="…">`,
 *    or to a menu item's `<KeyHint action="…">`. Both read the current key.
 * 4. Make it work: register a handler for the id in the container that owns
 *    the action, with `useShortcuts({ "<id>": () => … })` from
 *    `packages/web/src/lib/shortcuts/state.ts`.
 *
 * The shortcut list and Settings → Shortcuts pick the action up from here.
 *
 * ## Bindings
 *
 * A binding is one step, or two steps separated by a space that are pressed
 * within `SEQUENCE_TIMEOUT_MS` ("g n"). A step is a key with optional
 * modifiers in the order ctrl, alt, shift, meta ("shift+a", "ctrl+k"). Letters
 * are lower case; other printable keys are the character they type ("?", "/"),
 * so Shift is never written with them. Named keys use the DOM `key` name in
 * lower case ("escape", "arrowleft").
 *
 * A default may use `mod`: the Command key on Apple devices and Ctrl elsewhere
 * (`bindingOnDevice`). Readers' own keys always name the real modifier.
 */

export const SEQUENCE_TIMEOUT_MS = 1000

export type ShortcutGroup = "move" | "topics" | "posts" | "playback" | "help"

/** The order of the groups in the shortcut list and in Settings. */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
    "move",
    "topics",
    "posts",
    "playback",
    "help",
]

/*
 * Defaults follow the feed readers people already know (Feedly, Inoreader):
 * j/k move between Posts, Shift+J/K between Subscriptions, m read, f
 * favorite, s save for later, v open the original, Shift+A mark all read, r
 * refresh, a add, ? help, and "g then <letter>" to go to a place. mod+k opens
 * a search over everything, as it does in most apps. Actions
 * used rarely (Digests, Notifications, Undo, the Topic actions) have no
 * default key (`null`); a reader can give them one in Settings.
 */
export const SHORTCUT_ACTIONS = [
    { id: "go.newPosts", group: "move", defaultBinding: "g n" },
    { id: "go.favorites", group: "move", defaultBinding: "g f" },
    { id: "go.later", group: "move", defaultBinding: "g l" },
    { id: "go.digests", group: "move", defaultBinding: null },
    { id: "go.notifications", group: "move", defaultBinding: null },
    { id: "go.settings", group: "move", defaultBinding: "g s" },
    { id: "subscription.next", group: "move", defaultBinding: "shift+j" },
    { id: "subscription.previous", group: "move", defaultBinding: "shift+k" },
    { id: "post.next", group: "move", defaultBinding: "j" },
    { id: "post.previous", group: "move", defaultBinding: "k" },
    { id: "post.close", group: "move", defaultBinding: "escape" },
    { id: "kind.all", group: "move", defaultBinding: "1" },
    { id: "kind.posts", group: "move", defaultBinding: "2" },
    { id: "kind.video", group: "move", defaultBinding: "3" },
    { id: "kind.podcast", group: "move", defaultBinding: "4" },
    { id: "search.focus", group: "move", defaultBinding: "/" },
    {
        id: "search.open",
        group: "move",
        defaultBinding: "mod+k",
        whileTyping: true,
    },
    { id: "post.toggleRead", group: "posts", defaultBinding: "m" },
    { id: "post.favorite", group: "posts", defaultBinding: "f" },
    { id: "post.later", group: "posts", defaultBinding: "s" },
    { id: "post.openOriginal", group: "posts", defaultBinding: "v" },
    { id: "post.copyLink", group: "posts", defaultBinding: null },
    { id: "list.markAllRead", group: "posts", defaultBinding: "shift+a" },
    { id: "list.undo", group: "posts", defaultBinding: null },
    { id: "subscription.refresh", group: "posts", defaultBinding: "r" },
    { id: "source.add", group: "posts", defaultBinding: "a" },
    { id: "help.shortcuts", group: "help", defaultBinding: "?" },
    // Media progress (#42): the player of an open video or podcast.
    { id: "playback.toggle", group: "playback", defaultBinding: "space" },
    { id: "playback.back", group: "playback", defaultBinding: "arrowleft" },
    { id: "playback.forward", group: "playback", defaultBinding: "arrowright" },
    // Topics (#41): the Subscriptions column and the structure dialog.
    { id: "topics.toggle", group: "topics", defaultBinding: null },
    { id: "topics.show", group: "topics", defaultBinding: null },
    { id: "topics.organize", group: "topics", defaultBinding: null },
] as const satisfies readonly ShortcutActionEntry[]

export type ShortcutActionEntry = {
    id: string
    group: ShortcutGroup
    /** null: no key until the reader chooses one in Settings. */
    defaultBinding: string | null
    /** Also runs in a text field, when its key types nothing there. */
    whileTyping?: true
}

export type ShortcutActionId = (typeof SHORTCUT_ACTIONS)[number]["id"]

/** The reader's own keys, by action. Only keys that differ from the default are kept. */
export type CustomShortcuts = Partial<Record<string, string>>

/** The key each action answers to now; null when it has none. */
export type ShortcutBindings = Record<ShortcutActionId, string | null>

export type ShortcutChangeResult =
    | { ok: true; custom: CustomShortcuts }
    | { ok: false; reason: "unknown-action" | "invalid" | "reserved" }
    | { ok: false; reason: "conflict"; conflictWith: ShortcutActionId }

const MODIFIERS = ["ctrl", "alt", "shift", "meta"] as const

const NAMED_KEYS = new Set([
    "escape",
    "enter",
    "tab",
    "space",
    "backspace",
    "delete",
    "insert",
    "home",
    "end",
    "pageup",
    "pagedown",
    "arrowup",
    "arrowdown",
    "arrowleft",
    "arrowright",
    ...Array.from({ length: 12 }, (_, index) => `f${index + 1}`),
])

/**
 * Space and the arrows belong to the reader focus (play, pause and seeking in
 * the player); Tab, Enter and Escape move through and close the interface.
 */
const RESERVED_KEYS = new Set([
    "space",
    "arrowup",
    "arrowdown",
    "arrowleft",
    "arrowright",
    "tab",
    "enter",
    "escape",
])

const MAX_BINDING_LENGTH = 40

export function shortcutAction(
    id: string,
): (typeof SHORTCUT_ACTIONS)[number] | undefined {
    return SHORTCUT_ACTIONS.find((action) => action.id === id)
}

export function isShortcutActionId(id: string): id is ShortcutActionId {
    return shortcutAction(id) !== undefined
}

type Step = { modifiers: string[]; key: string }

function parseStep(value: string): Step | null {
    if (value === "+") return { modifiers: [], key: "+" }
    // "ctrl++" is Ctrl with the plus key.
    const plusKey = value.length > 1 && value.endsWith("++")
    const parts = plusKey
        ? [...value.slice(0, -2).split("+"), "+"]
        : value.split("+")
    const key = parts.pop()?.toLowerCase() ?? ""
    const modifiers = parts.map((part) => part.toLowerCase())
    if (key.length === 0) return null
    if ([...key].length > 1 && !NAMED_KEYS.has(key)) return null
    if (modifiers.some((modifier) => !MODIFIERS.includes(modifier as never)))
        return null
    if (new Set(modifiers).size !== modifiers.length) return null
    // Shift changes the character itself ("?" is Shift+/), so it only pairs
    // with letters and named keys.
    if (
        modifiers.includes("shift") &&
        [...key].length === 1 &&
        key.toUpperCase() === key
    )
        return null
    return {
        modifiers: MODIFIERS.filter((modifier) => modifiers.includes(modifier)),
        key,
    }
}

function formatStep(step: Step): string {
    return [...step.modifiers, step.key].join("+")
}

function parseSteps(value: string): Step[] | null {
    if (value.length > MAX_BINDING_LENGTH) return null
    const parts = value.trim().split(/\s+/)
    if (parts.length === 0 || parts.length > 2 || parts[0] === "") return null
    const steps: Step[] = []
    for (const part of parts) {
        const step = parseStep(part)
        if (!step) return null
        steps.push(step)
    }
    // A sequence is two plain keys, like "g n".
    if (steps.length === 2 && steps.some((step) => step.modifiers.length > 0))
        return null
    return steps
}

/** The canonical form of a binding, or null when it is malformed. */
export function parseBinding(value: string): string | null {
    const steps = parseSteps(value)
    return steps ? steps.map(formatStep).join(" ") : null
}

/**
 * A binding with `mod` as the device's real modifier, which key presses and
 * keycaps have. Bindings without it stay as they are.
 */
export function bindingOnDevice(
    binding: string,
    modifier: "ctrl" | "meta",
): string {
    if (!binding.startsWith("mod+")) return binding
    return (
        parseBinding(`${modifier}+${binding.slice("mod+".length)}`) ?? binding
    )
}

/** Whether pressing a binding in a text field leaves the text alone. */
export function typesNothing(binding: string): boolean {
    const [step, second] = parseSteps(binding) ?? []
    // Ctrl with Alt is AltGr, which types characters on many layouts.
    return (
        step !== undefined &&
        second === undefined &&
        !step.modifiers.includes("alt") &&
        (step.modifiers.includes("ctrl") || step.modifiers.includes("meta"))
    )
}

/** The steps of a canonical binding, for display ("g n" → ["g", "n"]). */
export function bindingSteps(binding: string): string[] {
    return binding.split(" ")
}

function isReserved(binding: string): boolean {
    return (parseSteps(binding) ?? []).some((step) =>
        RESERVED_KEYS.has(step.key),
    )
}

/** `mod` takes both of its forms, so the same keys are free on every device. */
function clashes(a: string, b: string): boolean {
    return (["ctrl", "meta"] as const).some((modifier) =>
        sameKeys(bindingOnDevice(a, modifier), bindingOnDevice(b, modifier)),
    )
}

function sameKeys(a: string, b: string): boolean {
    if (a === b) return true
    const [aFirst, aSecond] = bindingSteps(a)
    const [bFirst, bSecond] = bindingSteps(b)
    // A single key that starts a sequence would make the sequence unreachable.
    return (
        (aSecond === undefined && bSecond !== undefined && aFirst === bFirst) ||
        (bSecond === undefined && aSecond !== undefined && aFirst === bFirst)
    )
}

/** The other action whose key clashes with `binding` for `actionId`, if any. */
export function findConflict(
    bindings: ShortcutBindings,
    actionId: string,
    binding: string,
): ShortcutActionId | null {
    for (const action of SHORTCUT_ACTIONS) {
        if (action.id === actionId) continue
        const other = bindings[action.id]
        if (other && clashes(other, binding)) return action.id
    }
    return null
}

/**
 * The key of every action: the reader's own keys first, then the defaults.
 * A custom key wins over another action's default, which is then left without
 * a key (a later release may add a default the reader already uses). Stored
 * keys for unknown actions, malformed keys and keys that clash with an earlier
 * custom key are ignored, so those actions fall back to their defaults.
 */
export function effectiveBindings(custom: CustomShortcuts): ShortcutBindings {
    const bindings = Object.fromEntries(
        SHORTCUT_ACTIONS.map((action) => [action.id, null]),
    ) as ShortcutBindings
    const taken: string[] = []
    const free = (binding: string) =>
        !taken.some((other) => clashes(other, binding))
    for (const action of SHORTCUT_ACTIONS) {
        const stored = custom[action.id]
        const binding = stored === undefined ? null : parseBinding(stored)
        if (binding && free(binding)) {
            bindings[action.id] = binding
            taken.push(binding)
        }
    }
    for (const action of SHORTCUT_ACTIONS) {
        if (bindings[action.id] !== null || action.defaultBinding === null)
            continue
        if (free(action.defaultBinding)) {
            bindings[action.id] = action.defaultBinding
            taken.push(action.defaultBinding)
        }
    }
    return bindings
}

/**
 * Gives `actionId` the key `value`. Refuses malformed and reserved keys and a
 * key another action uses (naming that action). Choosing the default again
 * drops the custom key.
 */
export function applyShortcutChange(
    custom: CustomShortcuts,
    actionId: string,
    value: string,
): ShortcutChangeResult {
    const action = shortcutAction(actionId)
    if (!action) return { ok: false, reason: "unknown-action" }
    const binding =
        value === action.defaultBinding ? value : parseBinding(value)
    if (!binding) return { ok: false, reason: "invalid" }
    if (binding !== action.defaultBinding && isReserved(binding))
        return { ok: false, reason: "reserved" }
    const conflictWith = findConflict(
        effectiveBindings(custom),
        actionId,
        binding,
    )
    if (conflictWith) return { ok: false, reason: "conflict", conflictWith }
    const next = withoutAction(custom, actionId)
    if (binding !== action.defaultBinding) next[actionId] = binding
    return { ok: true, custom: next }
}

/** Gives one action its default key again. */
export function resetShortcut(
    custom: CustomShortcuts,
    actionId: string,
): CustomShortcuts {
    return withoutAction(custom, actionId)
}

/** Keeps only known actions with well-formed keys, in canonical form. */
export function cleanCustomShortcuts(value: unknown): CustomShortcuts {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return {}
    const clean: CustomShortcuts = {}
    for (const [id, stored] of Object.entries(value)) {
        if (!isShortcutActionId(id) || typeof stored !== "string") continue
        const binding = parseBinding(stored)
        if (binding) clean[id] = binding
    }
    return clean
}

function withoutAction(
    custom: CustomShortcuts,
    actionId: string,
): CustomShortcuts {
    const next: CustomShortcuts = {}
    for (const [id, binding] of Object.entries(custom))
        if (id !== actionId && binding !== undefined) next[id] = binding
    return next
}
