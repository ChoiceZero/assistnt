FROM node:24-trixie-slim AS engines
COPY engines.mjs /
RUN node /engines.mjs /speech

FROM node:24-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=engines /speech /speech
COPY core.mjs licencias.md /app/
RUN mkdir /data && chown node /data
USER node
ENV NODE_ENV=production DATA_DIR=/data SPEECH_DIR=/speech LISTEN=0.0.0.0 HOST_ALIAS=host.docker.internal
VOLUME /data
EXPOSE 48765
HEALTHCHECK --interval=30s --start-period=20s --start-interval=1s CMD ["node", "-e", "fetch('http://127.0.0.1:48765/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "/app/core.mjs"]
