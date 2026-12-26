FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json .npmrc ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run build && chown -R node:node .next
USER node
ENV NODE_ENV=production
CMD ["npm","start"]
