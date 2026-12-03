# A disposable image of the current component source, not a deployed service.
# npm ci uses only the component's lockfile and public package registry.
FROM node:22-bookworm
RUN mkdir -p /app && chown node:node /app
WORKDIR /app
USER node
ENV DOTENV_CONFIG_PATH=/dev/null NO_COLOR=1 CI=true
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=node:node . .
# Prisma engines/client preparation may need registry access during build.
# No live database URL or Vault secrets are supplied.
RUN if [ -f prisma.config.ts ]; then npm run prisma:generate; fi
