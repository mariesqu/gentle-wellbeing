# Security policy

## What this extension does and does not do

`gentle-wellbeing` is deliberately small. It:

- reads and writes **one** JSON file, `wellbeing-reminders.json`, in the Pi agent directory
  (`$PI_CODING_AGENT_DIR`, default `~/.gentle-shell/agent`);
- draws terminal text through Pi's overlay API;
- registers one command, `/wellbeing`.

It does **not** open network connections, start processes, read your environment beyond your home directory,
`PI_CODING_AGENT_DIR`, `NO_COLOR` and the terminal size, collect telemetry, or read your files,
prompts or sessions. It has no runtime dependencies. A change to any of these properties is a
security-relevant change and must be called out in its pull request.

Like every Pi package, it runs with your user's permissions inside Gentle Shell. Read the source
(about 550 lines in `extensions/wellbeing/`) before installing, and pin a tag when you install from git.

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private reporting:
**Security → Report a vulnerability** on this repository. Include the affected version, how to
reproduce it and the impact you see. Reports about suspicious pull requests, dependencies or
releases are welcome too.

Only the latest release is supported.
