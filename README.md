# lol.xd
a league of legends analytics tool

## Tier list data

The crawler reads ranked solo queue matches from every rank on NA, EUW, EUNE and Korea, and stores them in Postgres, which runs in the k3s cluster. It then writes a tier list for each region and rank filter to the `tier_lists` table and to `data/tier-list.json`, with games and win, pick and ban rates. The site only reads the file, and shows sample data until it exists.

Needs Node 24 or newer, and a [Riot API key](https://developer.riotgames.com) and database URL in `.env.local`:

```
RIOT_API_KEY=RGAPI-...
DATABASE_URL=postgresql://lolxd:PASSWORD@127.0.0.1:5433/lolxd
```

The database is only reachable from inside the cluster, so keep `npm run db` running in another terminal while you use the commands below. It forwards port 5433. The password is in the `lol-xd-postgres` Secret:

```sh
kubectl --context k3s -n lol-xd get secret lol-xd-postgres -o jsonpath='{.data.POSTGRES_PASSWORD}' | base64 -d
```

`k8s/postgres.yaml` pins the database to node `s2`, since its 64 GiB volume is a folder on that node's disk. A second container holds the unused part of that space, so nothing else on the node can take it. There are no automatic backups.

Development keys expire after 24 hours. The crawler creates any missing tables when it starts. Tests use an in-memory Postgres, so they don't need a database.

```sh
npm run crawl                    # fetch 1,000 matches, then update the tier lists
npm run crawl -- --matches 5000
npm run crawl -- --hours 2       # as many as fit in 2 hours
npm run stats                    # only update the tier lists from stored matches
npm test
```

To copy matches from the old SQLite database, `data/matches.db`, run `node --env-file=.env.local crawler/import-sqlite.ts`.

The crawler always picks the region and rank with the fewest matches on the current patch. It uses 90% of the rate limit, which is roughly 6,000 matches an hour in total with a development key. Riot limits the Americas, Europe and Asia separately, so those run in parallel, while EUW and EUNE share one limit. Ctrl+C stops cleanly, and the next run carries on from there.

Each player's final items, runes, summoner spells, KDA, gold and CS are saved too, for champion pages later. The site doesn't use them yet. Matches imported from SQLite don't have them.

To save space, each crawl ends by deleting a region's matches from before the patch its All Ranks list is on. Tier lists stay saved until newer ones replace them.

Each tier list needs 1,000 matches on a patch, and leaves out champions with under 100 games in a role. Reaching 1,000 for all ten ranks takes about 6 hours for NA and Korea, and 12 for Europe. Lists that small only include the most popular champions, so expect to need several times that.

- **Games:** matches with the champion in that role
- **Win rate:** wins / games, per champion and role
- **Pick rate:** games in that role / all matches
- **Ban rate:** matches with the champion banned / all matches
- **Tier:** ranks every champion and role together by a score: win rate, plus 1.5 points each time pick rate doubles, plus 0.5 points per 10% ban rate. Bans don't have a role, so a champion's ban rate is split between its roles by pick rate. The top 10% are S, then A to 30%, B to 65%, C to 90%, and D for the rest

Riot doesn't include ranks in match data, so a match counts as the rank of the player it was found through. Matches from before the crawler saved ranks came from Emerald+ players, and count as Emerald.

Ranks are crawled equally, but most players are in the middle ones. So in filters that combine ranks, like Gold+, ranks with more matches than their share of the ladder are scaled down. The shares are estimates, set in `crawler/pools.ts`. The game and match counts shown are not scaled, but the minimums apply to the scaled ones.
