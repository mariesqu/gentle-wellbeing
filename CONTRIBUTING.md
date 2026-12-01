# Contributing

Thanks for helping! This repository follows the conventions of the Gentle Shell ecosystem
([gentle-shell](https://github.com/Gentleman-Programming/gentle-shell),
[gentle-shell-gpui](https://github.com/Gentleman-Programming/gentle-shell-gpui)), kept short.

## Before you start

- Search existing issues, then **open an issue** describing the bug or idea before sending code.
- Write issues, PRs and code in **English**.
- One topic per pull request. Refactors go in their own PR, marked `(no behavior change)`.
- This is an independent community project: see the notice in the README.

## Workflow

1. Branch as `type/short-description`, for example `feat/long-break-reminder` or `fix/overlay-resize`.
   Types: `feat`, `fix`, `docs`, `test`, `ci`, `refactor`, `chore`.
2. Write the test first. Logic lives in `extensions/wellbeing/core.ts` and has no Pi imports so it
   can be tested with `node --test`. Anything that decides *what* is shown or *when* belongs there;
   `index.ts` only wires it to Pi.
3. Run `npm test` (Node 22.18+; Node 24 recommended).
4. Update the README (and `CHANGELOG.md`) when you add or change a command, option or message.
5. Commit with [Conventional Commits](https://www.conventionalcommits.org/):
   `feat: add a long-break reminder`.
6. Open the PR as a **draft**, link the issue (`Closes #123`), and mark it ready when checks pass.
   For visual changes include a screenshot or recording and the terminal you tried it in.

## Rules that keep this extension trustworthy

- No network access, no spawned processes, no telemetry, no runtime dependencies. If you think a
  change needs one of them, say so in the issue first.
- Never let a reminder throw into the host: it must degrade to a one-line notice.
- Never capture keyboard input from the overlay.
- Every frame must be exactly the width and height it was asked for (the tests enforce this).

## AI assistance

You may use AI tools. You are responsible for what you submit: understand it, run the tests, and
mention in the PR if a tool wrote a substantial part.
