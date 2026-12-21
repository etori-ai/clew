# The connector uses only the Node runtime, including its built-in WebSocket for Qlik's Engine API.
# Node's official image is MIT; nothing else is installed.
FROM docker.io/library/node:26.15.1-bookworm-slim@sha256:7aca44a7e957ff8170d0ea1fcfdc4c5828cd31927abd829007d4e5b668ad207e
WORKDIR /connector
COPY LICENSE manifest.mjs connector.mjs verification.mjs statistics.mjs engine.mjs http.mjs server.mjs ./
ENV PORT=4048
EXPOSE 4048
USER node
CMD ["node", "server.mjs"]
