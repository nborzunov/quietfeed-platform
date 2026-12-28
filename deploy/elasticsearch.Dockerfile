# Elasticsearch for global search on Railway (issue #30, ADR 0004).
FROM docker.elastic.co/elasticsearch/elasticsearch:9.2.3
COPY --chown=1000:0 deploy/elasticsearch.yml config/elasticsearch.yml
COPY deploy/elasticsearch-start.sh /usr/local/bin/elasticsearch-start
# Railway mounts the volume as root; the start script hands it over and drops to user 1000.
USER root
ENTRYPOINT ["/usr/local/bin/elasticsearch-start"]
