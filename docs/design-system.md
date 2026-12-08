# Design system: Library Riso

Last updated: 08/12/2026

The owner chose the Riso direction on 08/12/2026 from twelve explored directions (decision 194). This file is the summary that code follows. The full reference, with component previews, is the "Library Riso" design system artifact: https://claude.ai/artifact/SpG3TBodJ34fF2eXDkbB36. The exploration canvas is https://claude.ai/artifact/7TWS41y5WEX7obFqS86srv.

Milestones 11 to 15 build new screens from what is here, without a design canvas of their own. The design refresh that follows milestone 15 then redesigns the whole app end to end and may change this file (decision 233).

Tokens are in `docs/design/riso-tokens.json`, the source of truth for both the web app and the Apple apps. Change a value there first, then in code.

## Principles

- Two inks on paper: the `ink` blue and the `pink` second ink on `paper`. Other colours appear only as states (`danger`, `success`) or inside the content.
- Pink is a fill, never text (2.1:1 on paper). Text on pink uses `on-pink`.
- Depth comes from hard offset shadows (`offset`, `offset-selected`) and 2px `ink-line` borders. No blur, gradients or translucency.
- Loud chrome, quiet reading: the reader body is Spectral at 60 to 70 characters a line in `ink-reading`.
- One misregistration per screen: the pink overprint ghost sits behind the single most important heading.

## Appearance

Follows the system setting by default. Light and Dark can be forced in Membership; on the web the choice is kept per browser (decision 195). Every token has a light and a dark value. The web app's styles are in `apps/web/src/riso.css`; change a token in `docs/design/riso-tokens.json` first, then mirror it there.

## Type

- Bricolage Grotesque (`display`): titles, item titles, buttons, chips, navigation.
- Spectral (`reading`): article bodies, transcripts, excerpts.
- System font: iOS and macOS controls, search fields, toolbars and tab labels, so Dynamic Type works. Large titles and item titles stay in Bricolage.

Both web fonts are under the SIL Open Font License and are bundled in the Apple apps.

## Platforms

| Surface | Navigation |
|---|---|
| Web, desktop | `plate` sidebar with halftone dots, Library list with the Up next block of offset cards beside it, reader |
| Web, mobile | Header with menu and search, chip row for sections, reader with a bottom bar (Highlight, Mark done) |
| iOS | Large title, system search field, tab bar on `paper-raised` (Library, Periodicals, Encyclopedia, Librarian, Desk) with the current tab on a pink pill; reader toolbar (Aa, highlight, ask the Librarian, Done); Done and Archive are swipes on Library rows |
| macOS | Source list on `plate`, unified toolbar, list and reader |

## Components

Button, Chip, QueueCard, SidebarNav, TabBar, DisplayTitle, Highlight and Note are specified in the artifact, each with guidelines and a live preview in both themes.
