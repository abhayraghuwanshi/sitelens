FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY config ./config
COPY src ./src
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
# Mount a persistent volume at /data; it must be writable by the "node" user.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8080
CMD ["node", "src/main.mjs"]
