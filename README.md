# lol.xd
a league of legends analytics tool

## Tier list data

The crawler reads ranked solo queue matches from Emerald+ players on NA, stores them in `data/matches.db` (SQLite), and writes win, pick and ban rates to `data/tier-list.json`. The site only reads that file, and shows sample data until it exists.

Needs Node 24 or newer and a [Riot API key](https://developer.riotgames.com) in `.env.local`:

```
RIOT_API_KEY=RGAPI-...
```

Development keys expire after 24 hours.

```sh
npm run crawl                    # fetch 1,000 matches, then update the tier list
npm run crawl -- --matches 5000
npm run crawl -- --hours 4       # as many as fit in 4 hours
npm run stats                    # only update the tier list from stored matches
npm test
```

The crawler uses 90% of the rate limit, which is roughly 1,700 matches an hour with a development key. Ctrl+C stops cleanly, and the next run carries on from there. The tier list needs 1,000 matches on a patch, and leaves out champions with under 100 games in a role.

- **Win rate:** wins / games, per champion and role
- **Pick rate:** games in that role / all matches
- **Ban rate:** matches with the champion banned / all matches
- **Tier:** ranks every champion and role together by win rate. The top 10% are S, then A to 30%, B to 65%, C to 90%, and D for the rest

Riot doesn't include ranks in match data, so "Emerald+" means at least one player in the match was Emerald or higher.
