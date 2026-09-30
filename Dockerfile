FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV SERVER_PORT=8080

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY public ./public

EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --spider -q http://localhost:8080/api/health || exit 1

CMD ["node", "src/server.js"]