FROM node:24-bookworm-slim
WORKDIR /app
ARG UI_ORIGIN=https://lavder205.github.io
ENV PORT=8080 HOST=0.0.0.0 DATA_DIR=/data UI_ORIGIN=${UI_ORIGIN}
COPY --chown=node:node package.json ./
COPY --chown=node:node src/ ./src/
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
VOLUME ["/data"]
CMD ["node", "src/server.js"]
