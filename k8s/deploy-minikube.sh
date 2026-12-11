#!/usr/bin/env bash
set -euo pipefail

# Ir siempre a la raiz del proyecto
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> [1/6] Verificando herramientas necesarias..."
for cmd in docker kubectl minikube; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' no esta instalado o no esta en el PATH." >&2
    exit 1
  fi
done

echo "==> [2/6] Verificando estado del cluster Minikube..."
if ! minikube status >/dev/null 2>&1; then
  echo "Iniciando Minikube con driver Docker..."
  minikube start --driver=docker
else
  echo "Minikube ya esta en ejecucion."
fi

echo "==> [3/6] Construyendo imagenes Docker dentro del entorno de Minikube..."
eval "$(minikube -p minikube docker-env --shell=bash)"

# Pre-descargar imagenes base con barra de progreso visible (evita que el legacy
# builder parezca congelado en "Pull complete" cuando falta docker-buildx)
for base_img in postgres:16-alpine node:24-alpine elixir:1.18-alpine; do
  if ! docker image inspect "$base_img" >/dev/null 2>&1; then
    echo "  -> Descargando imagen base $base_img..."
    docker pull "$base_img"
  fi
done

echo "  -> [1/4] Construyendo hackatec-postgres:latest..."
docker build -t hackatec-postgres:latest ./database
echo "  -> [2/4] Construyendo hackatec-backend:latest..."
docker build -t hackatec-backend:latest ./Hackatec2026-AppWebMovil-backend
echo "  -> [3/4] Construyendo hackatec-phoenix:latest..."
docker build -t hackatec-phoenix:latest ./rtls-phoenix
echo "  -> [4/4] Construyendo hackatec-frontend:latest..."
docker build -t hackatec-frontend:latest -f ./hackatec2026-frontend/dockerfile ./hackatec2026-frontend

echo "==> [4/6] Aplicando manifiestos de Kubernetes..."
kubectl apply -f ./k8s/

echo "==> [5/6] Reiniciando deployments para cargar las imagenes actualizadas..."
kubectl rollout restart deployment/api-express deployment/rtls-phoenix deployment/frontend -n hackatec

echo "==> [6/6] Esperando a que los pods esten listos en el namespace 'hackatec'..."
kubectl rollout status deployment/postgres -n hackatec --timeout=120s
kubectl rollout status deployment/api-express -n hackatec --timeout=180s
kubectl rollout status deployment/rtls-phoenix -n hackatec --timeout=240s
kubectl rollout status deployment/frontend -n hackatec --timeout=180s

# Limpiar imagenes antiguas sin etiqueta (<none>) en Minikube para no llenar el disco del EC2
docker image prune -f >/dev/null 2>&1 || true

echo ""
echo "Despliegue completado con exito:"
kubectl get pods,svc,pvc -n hackatec

echo ""
echo "Para abrir la aplicacion en el navegador ejecuta una de estas opciones:"
echo "  Opcion A (Minikube directo):  minikube service frontend -n hackatec"
echo "  Opcion B (Port-Forward):      kubectl port-forward svc/frontend 64190:64190 -n hackatec"
echo "                                -> http://localhost:64190"
