---
inclusion: always
---

# Dangerous actions

An action is dangerous when it deletes or removes something from the user's account: deleting the account, unsubscribing from a Source, and any future delete, remove, reset or revoke action. This holds even when the thing can be added back later. Toggles that the same control undoes in one click (read, Favorite, Later), Sign out and navigation are not dangerous.

Every dangerous action must:

1. Ask for confirmation first in `ConfirmDialog` (`packages/web/src/lib/components/confirm-dialog.svelte`). The title asks about the consequence, the description says what is lost and whether it can be undone, a quiet keep action cancels, and the final action repeats the verb. Irreversible erasure also asks the user to type an identifying value; Delete account uses the email.
2. Be red. Buttons that perform or open the action use `dangerButtonClass` from `packages/web/src/lib/reader/styles.ts`. A menu item that opens it uses `text-danger`. Keep the `danger` token for these actions only.

When adding an action, decide whether it is dangerous and record that decision in the issue. See "Dangerous actions" in `DESIGN.md`.
