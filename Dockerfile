# Builds the web app and the signaling server into one small image.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/desktop/package.json apps/desktop/
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
COPY packages/drawing-engine/package.json packages/drawing-engine/
COPY packages/multiplayer/package.json packages/multiplayer/
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=5174
# The server bundle includes @tinta/shared; socket.io is its only runtime dependency.
RUN echo '{"name":"tinta-runtime","private":true,"type":"module"}' > package.json && npm install --omit=dev --no-audit --no-fund socket.io@4.8.4
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/desktop/dist apps/desktop/dist
EXPOSE 5174
USER node
CMD ["node", "apps/server/dist/index.js"]
