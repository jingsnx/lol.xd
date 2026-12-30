# lol.xd

A League of Legends analytics tool. A crawler collects ranked solo queue matches from NA, EUW, EUNE and Korea, and turns them into a tier list for each region and rank.

## k3s

Everything except the site runs in the `lol-xd` namespace:

- **Postgres** (`k8s/postgres.yaml`): stores matches and tier lists on node `s2`'s disk, with 64 GiB reserved. Only reachable from inside the namespace, or through `npm run db`. There are no automatic backups.
- **Crawler** (`k8s/crawler.yaml`): runs daily from 4 to 6 AM Pacific, and saves to Postgres. Each run ends by deleting matches from old patches.

The site reads `data/tier-list.json`, which the cluster doesn't update. To refresh it, run `npm run stats` with `npm run db` open in another terminal.

```sh
# Get the database password
kubectl --context k3s -n lol-xd get secret lol-xd-postgres -o jsonpath='{.data.POSTGRES_PASSWORD}' | base64 -d

# Copy RIOT_API_KEY from .env.local to the cluster
k8s/update-secret.sh

# Apply changes to the manifests
kubectl --context k3s apply -f k8s/

# Release a new crawler, used from the next run
docker build --platform linux/amd64 -t ghcr.io/jingsnx/lol-xd-crawler:latest --push .
```

## Champion tiering

Each champion and role gets a score, in points of win rate:

```
score = adjusted win rate + 1.25 × log2(pick rate) + 0.03 × ban rate × role share
```

- **Adjusted win rate:** counts 200 extra games at 50%, since a win rate from few games is unreliable. The site still shows the real one.
- **Pick rate:** each doubling adds 1.25 points, so a high win rate counts for less on a rarely played champion.
- **Ban rate:** each 10% adds 0.3 points. Bans don't have a role, so they're split by role share: the part of the champion's picks that are in that role.

All roles are ranked together by score. The top 10% are S, then A to 30%, B to 65%, C to 90%, and D for the rest.

A list needs 1,000 matches on a patch, and leaves out champions with under 100 games or a 0.5% pick rate in a role. In filters that combine ranks, like Gold+, over-crawled ranks are scaled down to match the real ladder.

The weights and cutoffs are in `crawler/stats.ts`, and the ladder shares in `crawler/pools.ts`.
