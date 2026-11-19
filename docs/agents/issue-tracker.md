# Issues and review

This repository uses GitHub issues at `nborzunov/media-crawler-app`. Use `gh` for issue and PR reads/updates. Project workflow is defined in `docs/project-management.md`.

Before implementation or review, read the issue body and discussion:

```sh
gh issue view <number> --repo nborzunov/media-crawler-app --comments
```

Session confirmation remains valid when the issue text is stale. Record it in the issue before handoff; retain the acceptance criteria. When work is ready for review, replace obsolete pending-confirmation or not-implemented claims with the PR, implementation commit, checks actually run, and known gaps. Check off only criteria supported by evidence; keep unresolved criteria and merge/deployment work distinct.

For review, pin a base SHA and head SHA. Read `CODING_STANDARDS.md`; provide its applicable references to the Standards reviewer and the issue plus accepted follow-up instructions to the Spec reviewer. For UI changes also assess the evidence described in `DESIGN.md`. Additional commits after a review are unreviewed until a review covers them; name the reviewed commit range in the handoff.

At handoff, keep the issue, PR evidence, and `CONTEXT.md` consistent. Preserve unrelated local edits. Branch/worktree and verification commands are in `docs/agents/workflow.md`.
