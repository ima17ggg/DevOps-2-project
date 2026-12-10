# Despliegue en Kubernetes (Minikube) — Hackatec 2026

Esta carpeta contiene todos los manifiestos necesarios para levantar los 4 servicios del proyecto en un clúster local de **Minikube** bajo el namespace `hackatec`.

## Arquitectura en el clúster

- **`00-namespace.yaml`**: Namespace aislado `hackatec`.
- **`01-configmap.yaml`**: Variables de configuración y URLs internas (`http://api-express:3000`, `http://rtls-phoenix:4000`, `ws://rtls-phoenix:4000`).
- **`02-secret.yaml`**: Credenciales de PostgreSQL, `JWT_SECRET` y `SECRET_KEY_BASE`.
- **`03-postgres.yaml`**: `PersistentVolumeClaim` (`2Gi`) + `Deployment` (`Recreate`) + `Service` (`ClusterIP:5432`). Inicializa automáticamente `schema_postgresql.sql` y `seed_postgresql.sql`.
- **`04-api-express.yaml`**: `Deployment` + `Service` (`ClusterIP:3000`) con `initContainer` que espera a PostgreSQL y sondas en `/health`.
- **`05-rtls-phoenix.yaml`**: `Deployment` (1 réplica por `LocationBuffer` en memoria) + `Service` (`ClusterIP:4000`) con sondas en `/api/rtls/health`.
- **`06-frontend.yaml`**: `Deployment` + `Service` (`NodePort` `64190 -> 30190`).
- **`07-ingress.yaml`**: `Ingress` opcional para dominio `hackatec.local`.

---

## Opción rápida (1 comando)

Desde la raíz del proyecto ejecuta:

```bash
./k8s/deploy-minikube.sh
```

---

## Opción manual paso a paso

### 1. Arrancar Minikube
```bash
minikube start --driver=docker
```

### 2. Construir las imágenes en el Docker interno de Minikube
```bash
# En Bash / Zsh:
eval "$(minikube -p minikube docker-env --shell=bash)"
# En Fish:
# minikube -p minikube docker-env --shell=fish | source

docker build -t hackatec-postgres:latest ./database
docker build -t hackatec-backend:latest ./Hackatec2026-AppWebMovil-backend
docker build -t hackatec-phoenix:latest ./rtls-phoenix
docker build -t hackatec-frontend:latest -f ./hackatec2026-frontend/dockerfile ./hackatec2026-frontend
```

### 3. Aplicar los manifiestos
```bash
kubectl apply -f ./k8s/
kubectl get pods -n hackatec -w
```

### 4. Acceder a la aplicación

- **Usando el túnel/servicio de Minikube:**
  ```bash
  minikube service frontend -n hackatec
  ```
- **Usando Port-Forward a `localhost:64190`:**
  ```bash
  kubectl port-forward svc/frontend 64190:64190 -n hackatec
  ```
  Luego abre `http://localhost:64190` (credenciales semilla: `admin@hackatec.com` / `admin123`).

### 5. (Opcional) Acceso por dominio con Ingress (`hackatec.local`)
```bash
minikube addons enable ingress
echo "$(minikube ip) hackatec.local" | sudo tee -a /etc/hosts
```
Luego abre `http://hackatec.local` (en Linux con driver Docker, si tu red no enruta directo a `minikube ip`, ejecuta `minikube tunnel` en otra terminal).

---

## Comandos útiles de operación

```bash
# Ver estado de pods, servicios y volúmenes
kubectl get pods,svc,pvc,ingress -n hackatec

# Ver logs de cada microservicio
kubectl logs -f deployment/api-express -n hackatec
kubectl logs -f deployment/rtls-phoenix -n hackatec
kubectl logs -f deployment/frontend -n hackatec
kubectl logs -f deployment/postgres -n hackatec

# Reiniciar un despliegue tras reconstruir su imagen
kubectl rollout restart deployment/api-express -n hackatec

# Eliminar todo el entorno de Kubernetes
kubectl delete namespace hackatec
```
