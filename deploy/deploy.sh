#!/usr/bin/env bash
set -euo pipefail
cd /opt/hackatec
sudo -u ubuntu git pull --ff-only
TAG=$(sudo -u ubuntu git rev-parse --short=12 HEAD)
K3S=/usr/local/bin/k3s

docker build -t hackatec-postgres:$TAG ./database
docker build -t hackatec-backend:$TAG ./Hackatec2026-AppWebMovil-backend
docker build -t hackatec-phoenix:$TAG -f deploy/Dockerfile.phoenix ./rtls-phoenix
docker build -t hackatec-web:$TAG -f deploy/Dockerfile.web ./hackatec2026-frontend
docker save hackatec-{postgres,backend,phoenix,web}:$TAG | $K3S ctr images import -

$K3S kubectl kustomize deploy/k8s | sed "s/:__TAG__/:$TAG/g" | $K3S kubectl apply -f -
for d in postgres api-express rtls-phoenix web; do
  $K3S kubectl -n hackatec rollout status deployment/$d --timeout=300s
done

# Borrar imagenes de versiones anteriores para no llenar el disco
docker images --format '{{.Repository}}:{{.Tag}}' | grep '^hackatec-' | grep -v ":$TAG\$" | xargs -r docker rmi || true
$K3S crictl rmi --prune || true
