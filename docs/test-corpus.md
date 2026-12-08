# Extraction test corpus

Last updated: 08/12/2026

Extraction quality decides whether the reader is usable, so it is tested against real pages saved in the repository.

## Why pages are saved

Live pages change. A test against a live page can fail with no code change, and the fix then damages working code. Fetch from the internet when adding to the corpus; run tests only against the saved copies.

## Layout

```
corpus/
  <slug>/
    source.html      The page as captured
    meta.json        URL, capture date, capture method, page category
    expected.md      The content a careful human would want from this page
    notes.md         Optional: what makes this page hard
```

## What belongs in it

Aim for 150 pages by the end of milestone 5, weighted towards technical content.

- Long-form articles and engineering blogs with code blocks in several languages
- Documentation pages with sidebars, tabs and callouts
- GitHub READMEs and repository pages
- Pages with math, tables, footnotes and diagrams
- X threads, Hacker News and Reddit discussions
- Newsletters on the web, paywalled articles as captured by a signed-in browser
- Pages in Dutch, French and other non-English languages
- The owner's list of pages that other tools parse badly

## Scoring

For each page compare the extractor's output with `expected.md`. The targets are starting values; change them only with a decision record.

- **Content recall:** share of expected text blocks present. Target 0.98 or higher.
- **Boilerplate leakage:** share of output blocks that are not in the expected content. Target 0.03 or lower.
- **Code fidelity:** every expected code block present with identical text, line breaks and indentation, and a language label where the source had one. Target: all of them.
- **Structure:** headings, lists and tables preserved in order. Target 0.95 or higher (decision 93).

CI fails when the corpus-wide average for any measure falls below its target, or when any page that previously passed now fails. Pages listed in `corpus/pending.json` are scored and reported but left out of the averages until the extractor passes them; CI fails if a listed page passes, so the list only shrinks (decision 136).

The suite is `packages/extractor/test/corpus.test.ts`. Pages that pass on every measure are listed in `corpus/baseline.json`. To see every page's scores, run `pnpm --filter @library/extractor corpus:report`; add `CORPUS_ARGS="--verbose <slug>"` to list what was missed or leaked, or `CORPUS_ARGS=--write-baseline` to record the pages that pass now. Write the baseline only when the list grows.

## Adding a page

1. Capture the page the way a client would (rendered content from a browser): in the owner's Chrome, or by listing it in `corpus/capture.txt` and adding the `capture` label to the pull request, which captures it with headless Chromium in GitHub Actions (decision 135). Pages that block automated browsers are skipped, not worked around. The workflow removes the per-visit tokens GitHub embeds in signed-out pages (`csrf_tokens`, `uploadToken`, the empty `user-login` meta) so that no page carries session data.
2. Write `expected.md` by hand from the page, not from extractor output.
3. Run the suite. If the page fails, fix the extractor or add a site-specific extractor; keep the page either way.
