# Test that the input box grows with the text

## Problem

The input box grows with what you write and scrolls after six lines. Nothing checks this automatically. A change to the styles can break it without any check failing.

## Evidence

- `src/style.css:47`: `#text` grows through CSS alone, with `field-sizing: content`, `--lines: 6`, `min-height: 48px` and `max-height: calc(var(--lines) * 1.4em + 24px)`. No script sets its height.
- A search for `style.css` in `test/` finds nothing.
- `package.json`: the tests run with `vitest run`. There is no browser test tool among the dependencies, but `electron` is already a dev dependency.

## Proposed approach

The height comes from the layout engine, so a test that only reads the CSS text would not prove that the box grows. Measure it in a real Chromium:

1. Load a small page with the real `src/style.css` and a `<textarea id="text">` in the same surrounding elements as in the app, in a hidden Electron window.
2. Set the text to one line, three lines, six lines and twenty lines, and measure the height each time.
3. Use the Electron that is already installed, so no new dependency is needed. If it cannot run where the checks run, for example without a display, make it a separate script and say so in the pull request, instead of skipping it silently.

## Acceptance criteria

- With one line, the box is at least 48px high.
- With three lines it is higher than with one, and with six lines higher than with three.
- With twenty lines it is no higher than its computed `max-height`, and its content can be scrolled.
- After the text is cleared, it is back at its one-line height.
- The test fails when `field-sizing: content` is removed from `#text`.
- The test needs no network and no key, and `npm run check` still passes.

## Not part of this

- Changing how the box looks or how many lines it shows.
- `#notes textarea` in `src/room.css:258`, which uses the same property. It can follow later.
