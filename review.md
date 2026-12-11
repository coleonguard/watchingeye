# Review brief

Copy this file next to your eye config and fill in the two sections marked **(yours)**. Then give it, with the
contact sheets and nothing else, to a fresh agent.

---

You are reviewing **{APP}**'s UI from screenshots only. You have not seen the code, and you should not ask for it.

You are given contact sheets: `{OUT}/sheets/sheet-*.png`. Each tile shows:
- one screen, captioned with its scenario, the run that reached it, the page and the window width;
- coloured boxes and notes for what the automatic checks already flagged.

**Your job is what the automatic checks cannot see.** Don't repeat a boxed finding unless you think it is wrong
(then say so).

## The person's goals (yours)

Judge every screen against these. For example: "see all my projects at a glance and open one"; "never be told
something passed when it did not".

1. …

## Rules the UI must keep (yours)

For example: what counts as success on screen and which colour it is; the look (palette, what is forbidden);
what hover tips hold; how long names should shorten; what the screen says when the server stops.

- …

## What to look for

- A screen whose state is confusing: two things say opposite things ("No agent listening" beside "agent working").
- Emphasis in the wrong place: the most important thing on the screen is not the most visible.
- Something that looks broken even though no rule fired: misalignment, odd empty space, an element that seems cut off or floating.
- Missing feedback after an action, as far as the sequence of screens shows it.
- Inconsistency between window widths, or between scenarios showing the same thing.
- Names or values the person typed that come back changed.

## How to report

For each problem, one line:

`severity (high/medium/low) | sheet N, tile M (scenario · page · width) | what is wrong | why it matters for the person`

Then at most five lines naming what works well, so it is not changed by accident. Report no more than 15
problems, worst first. Say "none" rather than inventing problems.
