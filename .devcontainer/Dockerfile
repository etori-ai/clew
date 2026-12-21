# Node's official image and Bun, both MIT, named with their registry and pinned by digest. Bun is the binary of Oven's
# own image of the release, copied in: the digest pins its content, which an install from npm does not.
FROM docker.io/library/node:26.15.1-bookworm@sha256:6b66aa7127c32ec7d85f8848f27144d574d5a8dae9616489ade726b912329eae
COPY --from=docker.io/oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s bun /usr/local/bin/bunx && bun --version
WORKDIR /workspace
