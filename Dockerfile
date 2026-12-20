# ============ 1) Yig'ish: TypeScript → dist/, Mini App → public/ ============
FROM node:24-trixie-slim AS build
WORKDIR /app
# Puppeteer o'z Chrome'ini yuklamasin — runtime'da Debian chromium ishlatiladi.
ENV PUPPETEER_SKIP_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY webapp ./webapp
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ============ 2) Ishga tushirish ============
FROM node:24-trixie-slim AS runtime

# chromium — PDF; fonts-noto-core (faqat Noto Sans oilasi qoldiriladi) + DejaVu —
# lotin, kirill va oʻzbekcha (oʻ, gʻ, ʼ) belgilar toʻliq; tini — Chromium jarayonlarini tozalaydi.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      chromium fonts-noto-core fonts-dejavu-core fontconfig tini ca-certificates \
 && find /usr/share/fonts/truetype/noto -type f ! -name 'NotoSans-*' -delete \
 && fc-cache -f \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*

ENV NODE_ENV=production \
    CHROMIUM_PATH=/usr/bin/chromium \
    DATA_DIR=/app/data \
    HOST=0.0.0.0 \
    PORT=3000 \
    XDG_CONFIG_HOME=/tmp/.config \
    XDG_CACHE_HOME=/tmp/.cache

WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
# Cheklar keshi (oylik statistika) shu yerda saqlanadi — docker volume ulanadi.
RUN mkdir -p /app/data && chown node:node /app/data && chmod 700 /app/data

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/index.js"]
