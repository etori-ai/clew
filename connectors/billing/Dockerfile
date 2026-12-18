# The connector uses only the Node runtime. Node's official image is MIT; nothing else is installed.
FROM docker.io/library/node:26.15.1-bookworm-slim@sha256:7aca44a7e957ff8170d0ea1fcfdc4c5828cd31927abd829007d4e5b668ad207e
WORKDIR /connector
COPY LICENSE manifest.mjs connector.mjs document.mjs customers.mjs verification.mjs records.mjs billingpreprocessor.mjs gateway.mjs settings.mjs service.mjs http.mjs server.mjs ./
ENV PORT=4056
EXPOSE 4056
USER node
CMD ["node", "server.mjs"]
