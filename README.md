# trippy

A Claude Code mod that makes the terminal go trippy: peacock eyes
breathe and flow behind the conversation, lines melt, comets leave echoes, and
colours drift, for about ten minutes. Then it is gone.

| Type | What happens |
| --- | --- |
| `/trippy` | On at level 1, or off if it is running |
| `/trippy 1` to `5` | Go to that level, up or down. 5 starts at full strength. |
| `/trippy status` | Level and time left |
| `/trippy off` | Turn it off now |

It builds over 3 minutes, holds for 4 and fades over 3. Picking another level
replaces the one you are at and starts the clock again. Level 5 skips the
build-up.

Claude's replies go too: lines ripple like a flag, swell and close like a
breath, drip wax from their letters and leave echoes, with colour running
through them. Each effect comes and goes on its own: sometimes all the text,
sometimes a few lines, sometimes none, so it stays readable. Each level adds to
the one below:

| Level | Replies |
| --- | --- |
| 1 | Untouched: only the window, band, spinner and status line move |
| 2 | Faint colour and a slight breath, in their usual place |
| 3 | Small waves and the first echoes; lines now stand a row apart |
| 4 | Taller waves, deeper breaths, and letters start to melt |
| 5 | Everything at full strength |

Code blocks, tables and links stay still, and so does a paragraph with
characters wider than one cell, such as emoji.

It writes no setting, theme or file, so there is nothing to restore: a crash
ends the show too. Only the drawing changes: what is stored, copied with
`/copy` and sent to the model stays as written, and it makes no model calls.
The window and the moving replies need the fullscreen interface
(`/tui fullscreen`); elsewhere only the band above the prompt, the spinner and
the status line move.

## Install

At the prompt of a terminal session:

```
/plugin install trippy --marketplace jasonadams1326/trippy
```

Answer `y` to add the marketplace, then choose a scope. Or from a shell:

```
claude plugin install trippy --marketplace jasonadams1326/trippy
```

In the desktop app: click + next to the prompt box, then Plugins, Add
marketplace with `jasonadams1326/trippy`, then Add plugin.

## Working on it

- `hooks/curve.ts` is the strength curve, `hooks/paint.ts` the pictures (pure
  functions of time and level), `hooks/register.tsx` the command, the timer and
  the drawing. Check with `claude plugin validate .` and `claude plugin test .`.
- `hooks/words.ts` splits a reply into prose that waves and parts that stay still.
- In `hooks/paint.ts`, `settle` places every letter (wave, breath, melt),
  `proseWords` draws them with the wax and echoes, and `gustOf` decides how
  much of an effect a line gets now. `JOINS` is the strength at which each effect
  starts; `TOPS` in `hooks/curve.ts` is the strength each level reaches. To make an effect stronger, change `ROOMS`
  (space, drip length), `CREST` (wave height), `SWELL` (breath) or the shades in `proseWords`.
- Replies must stay readable: no letter is ever hidden, echoes never touch a
  letter's side, lines that wave keep a blank row between them, and effects ebb. Tests hold
  the first of these; judge the rest by looking at rendered frames.
- Load the `plugin-authoring` skill before changing it.
- Replies are toasts with an empty command answer on purpose: a text answer
  puts `/trippy` in later model requests.
- The window's rings are braille on purpose: `(` and `)` beside code read as
  syntax. The literal `(o) (O) (o)` stays in the band.
- The window repaints 4 times a second; replies, the band and spinner 8. Changed cells
  are what costs CPU: about 20% of one core at full strength with replies on screen
  (130x48). The tests hold it to no flashing.
- Never write settings or a theme: that is why nothing needs restoring.
- To try a change live: `claude --plugin-dir <this folder>`, get a reply, then
  `/trippy 5` for full strength. Tested in tmux, not directly in Ghostty.
- To release: raise `version` in `plugin.json`, push, then
  `claude plugin marketplace update trippy` and `claude plugin update trippy@trippy`.
