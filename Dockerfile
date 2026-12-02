FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY scripts ./scripts
COPY dist ./dist

ENV PORT=3210
EXPOSE 3210

VOLUME ["/app/data"]

CMD ["node", "server/index.js"]
