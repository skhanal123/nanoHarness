## claim

C36 — Windows `--sandbox auto` maps workspace to a POSIX WSL path for bwrap bind (regression)

## context

As a Windows adopter, I run bash chores with `--sandbox auto` so kernel isolation wraps only my workspace inside WSL.

## failure means

bwrap receives a mangled bind such as `C:mntcUsers…`, omits the workspace bind, or uses Windows backslashes — sandboxed bash cannot access the repo (L4 T006run1).

## success observable

For recorded Windows workspace shapes, wslpath input uses forward slashes; bwrap `--bind` / `--chdir` argv uses the expected `/mnt/c/...` path with no backslashes or `C:mnt` smash.

## not duplicate of

C11 `smoke-sandbox.mjs` covers argv planning smoke; this fixture is an L2 regression oracle tied to the L4 pilot incident with explicit path cases.

## added because

L4 T006run1 UX failure (`C:mntcUsers…` bwrap error); fixed in `winPathForWslpathArg` / T006run4b.

## oracle

`oracle.mjs` — hermetic argv checks on `winPathForWslpathArg`, `buildBwrapArgv`, and `buildWslArgv` (no live WSL required).