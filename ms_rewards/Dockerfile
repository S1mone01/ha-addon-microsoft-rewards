FROM ghcr.io/thenetsky/microsoft-rewards-script:5

LABEL \
    io.hass.name="Microsoft Rewards Script (v5 API)" \
    io.hass.description="Microsoft Rewards automation in pure API/HTTP mode using pre-loaded sessions" \
    io.hass.arch="aarch64|amd64" \
    io.hass.type="addon" \
    io.hass.version="5.0.0"

ENV CONFIG_REWARDS_MODE="api" \
    FORCE_HEADLESS="1"

COPY rootfs/usr/local/bin/ha-sync-config.mjs /usr/local/bin/ha-sync-config.mjs
COPY rootfs/usr/local/bin/ha-entrypoint.sh /usr/local/bin/ha-entrypoint.sh

RUN sed -i 's/\r$//' /usr/local/bin/ha-entrypoint.sh /usr/local/bin/ha-sync-config.mjs \
    && chmod 0755 /usr/local/bin/ha-entrypoint.sh \
    && chmod 0644 /usr/local/bin/ha-sync-config.mjs

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/ha-entrypoint.sh"]
