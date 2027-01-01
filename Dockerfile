# The crawler only. The site isn't included.
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Only the site needs these. Versions still come from the lockfile.
RUN npm pkg delete devDependencies dependencies.next dependencies.react \
      dependencies.react-dom dependencies.@neon/config dependencies.@neon/env \
      dependencies.@vercel/analytics dependencies.@vercel/blob \
  && npm install --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY crawler ./crawler
COPY src/lib/types.ts src/lib/ddragon-url.ts ./src/lib/
# The crawler also writes tier-list.json here.
RUN mkdir data && chown node:node data
# Numeric, so Kubernetes can tell it isn't root.
USER 1000
ENTRYPOINT ["node", "crawler/main.ts"]
CMD ["crawl", "--hours", "2"]
