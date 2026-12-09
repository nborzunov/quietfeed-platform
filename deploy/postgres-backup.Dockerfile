FROM postgres:18-bookworm
RUN apt-get update \
    && apt-get install -y --no-install-recommends awscli \
    && rm -rf /var/lib/apt/lists/*
COPY deploy/postgres-backup.sh /usr/local/bin/postgres-backup
USER postgres
ENTRYPOINT ["/usr/local/bin/postgres-backup"]
CMD ["backup"]
