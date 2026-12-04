# Working in Emberdeep inside the phAIze container

This file is for agents (Claude Code, Codex) that phAIze runs on this project.
These limits come from the container and the project's permission settings. They are not bugs to fix or work around. Each item below has already cost a task or a retry, so read this before you plan any step that runs a command.

## What the container allows

| You can | You cannot |
|---|---|
| Read any project file | Write project files from a shell command, a script or a program you start |
| Create, edit and delete project files with the **file tools** (write/edit/delete) | Use the network (no internet, no local network, no `npm install`, no downloads) |
| Run commands (`node`, `node --test`, `powershell`) | Touch anything outside the project folder |
| Start child processes such as headless Chrome | Rely on `git` inside the container (it reports "not a work tree" or "Permission denied") |

The rule that matters most: **only the file tools can write into the project.** A process you start from the shell gets "Access is denied" if it writes anywhere in the project. That covers Chrome's `--screenshot`, Node's `fs.writeFile`, Python, `Set-Content`, `>` redirects and `npm` scripts that write files.

## Do not try

1. **Screenshots or other binary files into the project.**
   - Chrome's `--screenshot=<project>\x.png` fails with "Access is denied (0x5)".
   - The file tools write text only, so a PNG cannot be produced at all.
   - Do not retry with another path, another browser or another flag.
2. **Retrying a headless Chrome run that timed out.**
   - A timed-out run can leave `chrome.exe` holding the profile, and after that every shell command times out too.
   - After one timeout, stop using Chrome for the rest of the task and report it.
3. **Fixing line endings with a script.**
   - Project files are CRLF. A shell script cannot write the fix back (denied).
   - Write the whole file with the file tool using CRLF line endings, or report the bare-LF lines and leave them.
4. **The full `npm test` suite.**
   - It takes about 50 s on the owner's machine but goes past the 300 s tool limit in the container.
   - Run only the test files your change touches: `node --test tests/<name>.test.mjs` (several files in one call is fine).
   - Say which files you ran. The owner runs the full suite before committing.
5. **`git` for history or diffs.** It does not work in the container. To see what changed, read the files, and do not report "unverified" only because git failed.
6. **Commits, branches or pushes.** The owner does these. Leave the work uncommitted.
7. **Tools the provider does not support in phAIze.** One Codex run was stopped for using an unsupported tool or item. Stay with plain commands and the file tools.

## Checking your work without those

- **Visual checks:** render to text, not to an image.
  - Run headless Chrome with `--dump-dom` so the result prints to stdout, which needs no file write. `board_preview.html?check=1` already prints a JSON layout report this way.
  - Or draw into a fake canvas in a `node:vm` sandbox that records `fillText` calls and rectangles, as `tests/bounty-board-integration.test.mjs` does.
  - Report what was checked and say plainly that nobody has looked at a picture.
- **Game logic:** run it in a `node:vm` sandbox like the existing `tests/*.test.mjs`. Load the real files rather than hand-written fixtures. Two reviews of t3 failed only because the reviewer's own fixture was wrong.
- **Live-game checks:** cannot be done in the container. Leave them as open items for the owner.

## Reviews

- A reviewer checks the task's acceptance criteria against the files and test runs that exist. It does not ask for a live browser check or a full-suite run, because the container cannot do either.
- A missing tool (git, Chrome, the full suite) is a limit to note, not a failed criterion. Fail a criterion only for a real defect in the work.
