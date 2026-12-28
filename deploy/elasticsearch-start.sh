#!/bin/bash
# Gives the mounted volume to Elasticsearch's user, which refuses to run as root.
set -euo pipefail
: "${ELASTIC_PASSWORD:?ELASTIC_PASSWORD is not set}"
mkdir -p /data/elasticsearch
chown -R 1000:0 /data/elasticsearch
exec chroot --userspec=1000:0 --skip-chdir / /usr/local/bin/docker-entrypoint.sh eswrapper
