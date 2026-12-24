FROM node:22-alpine

WORKDIR /app

# System Chromium plus Thai fonts are required for server-side certificate PDFs.
RUN apk add --no-cache chromium nss freetype harfbuzz ttf-freefont font-noto fonts-thai-tlwg

COPY package*.json ./
RUN npm config set fetch-retries 6 && \
    npm config set fetch-retry-factor 2 && \
    npm config set fetch-retry-mintimeout 10000 && \
    npm config set fetch-retry-maxtimeout 120000 && \
    npm config set fetch-timeout 300000 && \
    npm ci --no-audit --no-fund

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS=--max-old-space-size=4096
ENV CHROMIUM_PATH=/usr/bin/chromium-browser

RUN if [ -d src/generated/prisma-v2 ]; then \
      echo "Using committed generated Prisma client from src/generated/prisma-v2"; \
    elif [ -f prisma/schema.v2.prisma ]; then \
      npx prisma generate --schema prisma/schema.v2.prisma; \
    elif [ -f prisma/schema.prisma ]; then \
      npx prisma generate --schema prisma/schema.prisma; \
    elif [ -f schema.prisma ]; then \
      npx prisma generate --schema schema.prisma; \
    else \
      echo "Skipping prisma generate: schema file not found and no generated client directory exists"; \
    fi && npm run build

# Normalize the entrypoint for Windows checkouts.
RUN tr -d '\r' < docker/entrypoint.sh > /usr/local/bin/lms-entrypoint && \
    chown -R node:node /app
USER node

EXPOSE 3000

ENTRYPOINT ["sh", "/usr/local/bin/lms-entrypoint"]
CMD ["npm", "run", "start", "--", "-H", "0.0.0.0", "-p", "3000"]
