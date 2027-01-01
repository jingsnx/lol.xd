# lol.xd

A League of Legends analytics tool. A crawler collects ranked solo queue matches from NA, EUW, EUNE and Korea, and turns them into a tier list for each region and rank.

## k3s

Everything except the site runs in the `lol-xd` namespace:

- **Postgres** (`k8s/postgres.yaml`): stores matches and tier lists on node `s2`'s disk, with 64 GiB reserved. Only reachable from inside the namespace, or through `npm run db`. There are no automatic backups.
- **Crawler** (`k8s/crawler.yaml`): runs daily from midnight to 6 AM Pacific, and saves to Postgres. Each run ends by sending the tier lists to the site and deleting matches from old patches.

## Updating the site

The site runs on Vercel and can't reach Postgres. Instead, the crawler sends every tier list to `PUT /api/tier-list`, which saves them in Vercel Blob. The site caches them and refreshes that cache every 12 hours, without a redeploy, so new lists can take about half a day to show up. If this fails, the crawler logs it and tries again on its next run.

To set it up:

1. Create a **private** Blob store in Vercel and connect it to the project.
2. Add a `SITE_UPDATE_TOKEN` to the Vercel project, such as from `openssl rand -hex 32`, and redeploy.
3. Add the same token to `.env.local`, then run `k8s/update-secret.sh`.
4. Release a new crawler and apply the manifests, as below.

Without a Blob store, or until the first update, the site reads `data/tier-list.json`. `npm run stats` refreshes that file, with `npm run db` open in another terminal. It also sends the lists to the site if `SITE_URL` and `SITE_UPDATE_TOKEN` are set.

## Commands

```sh
# Get the database password
kubectl --context k3s -n lol-xd get secret lol-xd-postgres -o jsonpath='{.data.POSTGRES_PASSWORD}' | base64 -d

# Copy RIOT_API_KEY and SITE_UPDATE_TOKEN from .env.local to the cluster
k8s/update-secret.sh

# Apply changes to the manifests
kubectl --context k3s apply -f k8s/

# Release a new crawler, used from the next run
docker build --platform linux/amd64 -t ghcr.io/jingsnx/lol-xd-crawler:latest --push .
```

## Champion tiering

Each champion and role gets a score, in points of win rate:

```
score = win rate + 1.5 × log2(pick rate) + 0.05 × ban rate × role share
```

- **Pick rate:** each doubling adds 1.5 points, so a high win rate counts for less on a rarely played champion.
- **Ban rate:** each 10% adds 0.5 points. Bans don't have a role, so they're split by role share: the part of the champion's picks that are in that role.

All roles are ranked together by score. The top 10% are S, then A to 30%, B to 65%, C to 90%, and D for the rest.

A list needs 1,000 matches on a patch, and leaves out champions with under 100 games or a 0.5% pick rate in a role. In filters that combine ranks, like Gold+, over-crawled ranks are scaled down to match the real ladder.

The weights and cutoffs are in `crawler/stats.ts`, and the ladder shares in `crawler/pools.ts`.
