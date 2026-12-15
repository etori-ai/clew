# The connector uses only the Node runtime. Node's official image is MIT; nothing else is installed. The tool runtime
# it asks is a separate image (compose.yaml).
FROM docker.io/library/node:26.13.0-bookworm-slim@sha256:add5c17c14752c54d2f3d519ec46a3815684d41c33f198bcb09fb998f7dcbf68
WORKDIR /connector
COPY LICENSE manifest.mjs connector.mjs config.mjs engine.mjs http.mjs links.mjs material.mjs typed-table.mjs shapes.mjs store.mjs verification.mjs server.mjs ./
# The bytes live here while the process does; mount a tmpfs over it to keep them off the disk.
RUN mkdir -m 0700 /workbench && chown node:node /workbench
ENV PORT=4057 WORKBENCH_DIRECTORY=/workbench
EXPOSE 4057
USER node
CMD ["node", "server.mjs"]
