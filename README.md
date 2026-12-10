# Knoch Match Day Line Up

iPad lineup app for Knoch Knights wrestling dual meets. Coaches only — please don't share the link publicly.

- `index.html` — the app (open on the iPad in Safari, then Share → Add to Home Screen).
- `data.json` — schedule, rosters, weights wrestled and records from PA-Wrestling.com.
- `.github/workflows/refresh.yml` — runs daily at 1:43 PM Eastern; refreshes `data.json` only when there is a dual meet the next day. Run it by hand from the **Actions** tab → *Refresh lineup data* → **Run workflow**.

Weigh-ins, locks and settings are stored on each iPad, not in this repository.
