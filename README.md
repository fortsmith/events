# Are You Going?

A simple events calendar for Fort Smith, NWT, at https://areyougoing.ca.

## How it works

- `index.html`, `assets/` — the site (plain HTML, CSS and JavaScript, no build step).
- `data/events.json` — every listing. The page reads this file, so adding an event never touches the code.
- `posters/` — poster images, one per event.

Past events drop off automatically. "This week" is the next 7 days; everything later goes in "Coming up".

## Adding an event

Add the poster to `posters/` and an entry to `events` in `data/events.json`:

```json
{
  "id": "karaoke-2026-12-18",
  "title": "Community Karaoke Night",
  "start": "2026-12-18T19:00",
  "end": null,
  "venue": "Legion Hall",
  "price": "Free",
  "category": "music",
  "organizer": "Fort Smith Pride",
  "description": "Optional short description.",
  "link": null,
  "poster": "posters/karaoke-2026-12-18.jpg"
}
```

- `start` / `end`: `YYYY-MM-DD` for all-day, `YYYY-MM-DDTHH:MM` with a time. `end` is optional.
- `category`: one of the keys in `categories`.

## Settings

In `data/events.json` → `site`:

- `submitEmail` — set it to show the "Got a poster?" section with a mail link. Empty hides it.
- `textSignupUrl` — address of the text-alert signup Worker (worker/). Empty hides the "Get the week by text" box.

## Hosting

Served by GitHub Pages from the `main` branch. A custom domain goes in a `CNAME` file at the root.
