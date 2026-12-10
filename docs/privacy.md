# Privacy policy

Effective 10/12/2026. This policy covers Library, a private reading library at `library.davidmat.com`, and its Chrome extension ("Library" on the Chrome Web Store). Library is run by one person for himself and a few people he invites. It is not a commercial service: there are no ads, no analytics and no tracking, and nothing is sold.

## What the extension does with your data

The extension works only for someone signed in to a Library account. It uses the session of the web app in the same Chrome profile and has no sign-in of its own.

- **Pages you save.** When you click the toolbar button, press its shortcut or capture an image, the extension reads that page as your browser shows it (its address, title and content, including pages you are signed in to) and sends it to your Library. It reads nothing from a page you do not save.
- **Highlights and notes.** When you highlight a passage or write a note on a page, the passage, its place on the page and your note are sent to your Library.
- **Images you capture.** When you choose "Capture image to Library", the image and its description on the page are sent to your Library.
- **Which pages are saved.** To show your highlights on a page you saved before and to mark the toolbar button, the extension keeps a list of the addresses of your saved pages in Chrome's extension storage, on your computer. It checks the page you are on against that list on your computer. The addresses of the pages you visit are not sent anywhere.
- **Settings.** The extension keeps its own small settings in Chrome's extension storage.

The extension sends data only to the Library API (`api.library.davidmat.com`). It does not send data to anyone else, it does not run remote code, and it does not use your data for advertising, credit or any purpose other than your Library.

## What the Library keeps

- Your account: your name, e-mail address, passkeys and a session cookie.
- What you save, from the extension, the web app or an assistant you connect: pages, files, videos, highlights, notes, Collections and what the Library writes about them (summaries, tags, links, Encyclopedia pages, cards and Chat).
- A log of changes made to your library, so that they can be undone.

It is stored on Cloudflare (databases in Western Europe, files in Cloudflare R2).

## Who else processes it

To summarise, tag, link and search your library, and to answer you in Chat, the Library sends the content you saved to AI model providers through Cloudflare's AI Gateway: Anthropic, OpenAI and Google, and Cloudflare Workers AI for transcribing audio. When the Librarian searches the web, its search queries go to Exa. These providers process the content to answer the request, under their API terms. Nobody else receives your data.

## Keeping and removing data

Your data is kept for as long as your account exists. You can delete any item, highlight or note in the app; deleted items go to the trash and are removed for good when you empty it. To close your account and remove everything in it, write to the contact address below.

Uninstalling the extension removes what it keeps in Chrome.

## Changes and contact

Changes to this policy are made in the [Library repository](https://github.com/davidmat/library/blob/main/docs/privacy.md), and its history shows every version. For questions or to remove your data, write to the developer e-mail address shown on the extension's Chrome Web Store page.
