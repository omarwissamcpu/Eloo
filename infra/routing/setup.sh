#!/usr/bin/env bash
# One-time setup of eloo's routing + search server on a fresh Ubuntu VPS.
# Usage:  ROUTING_HOST=routing.eloo.app SEARCH_HOST=search.eloo.app ./setup.sh
# Point both DNS names at this server's IP first, so HTTPS certificates can be issued.
set -euo pipefail
cd "$(dirname "$0")"

: "${ROUTING_HOST:?set ROUTING_HOST, e.g. routing.eloo.app}"
: "${SEARCH_HOST:?set SEARCH_HOST, e.g. search.eloo.app}"

if ! command -v docker >/dev/null; then
  echo "Installing Docker…"
  curl -fsSL https://get.docker.com | sh
fi

mkdir -p data
echo "Downloading the Iraq OpenStreetMap extract (Geofabrik)…"
curl -fL -o data/iraq-latest.osm.pbf https://download.geofabrik.de/asia/iraq-latest.osm.pbf

IMG=ghcr.io/project-osrm/osrm-backend:latest
for profile in car bike foot; do
  echo "Preparing the $profile routing graph (a few minutes each)…"
  mkdir -p "data/$profile"
  cp data/iraq-latest.osm.pbf "data/$profile/"
  docker run --rm -v "$PWD/data/$profile:/data" $IMG osrm-extract -p "/opt/$profile.lua" /data/iraq-latest.osm.pbf
  docker run --rm -v "$PWD/data/$profile:/data" $IMG osrm-partition /data/iraq-latest.osrm
  docker run --rm -v "$PWD/data/$profile:/data" $IMG osrm-customize /data/iraq-latest.osrm
  rm "data/$profile/iraq-latest.osm.pbf"
done

printf 'ROUTING_HOST=%s\nSEARCH_HOST=%s\n' "$ROUTING_HOST" "$SEARCH_HOST" > .env
docker compose up -d

echo
echo "Done. Photon downloads its search index on first start (can take a while)."
echo "Then set on the eloo backend:"
echo "  OSRM_URL=https://$ROUTING_HOST/car"
echo "  OSRM_BIKE_URL=https://$ROUTING_HOST/bike"
echo "  OSRM_FOOT_URL=https://$ROUTING_HOST/foot"
echo "  PHOTON_URL=https://$SEARCH_HOST"
echo "To refresh the map later, re-run this script (weekly or monthly)."
