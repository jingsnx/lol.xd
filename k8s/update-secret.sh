#!/bin/sh
# Copies RIOT_API_KEY and SITE_UPDATE_TOKEN from .env.local to the cluster, without printing them.
# Run it again whenever one changes. The next crawl uses the new values.
set -eu
cd "$(dirname "$0")/.."

# Built first, so that nothing is sent if a value is missing.
secret=$(node --env-file=.env.local -e '
  const stringData = {};
  for (const name of ["RIOT_API_KEY", "SITE_UPDATE_TOKEN"]) {
    const value = process.env[name];
    if (!value) {
      console.error(`${name} is missing from .env.local`);
      process.exit(1);
    }
    stringData[name] = value;
  }
  console.log(JSON.stringify({
    apiVersion: "v1",
    kind: "Secret",
    metadata: { name: "lol-xd-crawler", namespace: "lol-xd" },
    stringData,
  }));
')

# Server-side, since a normal apply also keeps a readable copy in an annotation.
printf '%s\n' "$secret" | kubectl --context k3s apply --server-side -f -
