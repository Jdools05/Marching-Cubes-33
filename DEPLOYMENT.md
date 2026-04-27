# Deployment

## Docker Compose

Build and run the service locally:

```bash
docker compose up --build -d
```

The app is exposed at `http://localhost:5000`. To use a different host port:

```bash
APP_PORT=8080 docker compose up --build -d
```

Stop the local service:

```bash
docker compose down
```

## Kubernetes

The Kubernetes manifest uses `jdools05/aoa-marching-cubes:latest` and deploys all resources to the `default` namespace. The Docker image includes `mri-data/dataset/Nifti` so the cluster does not need a separate data volume for the MRI viewer.

Build and push the image:

```bash
docker build -t jdools05/aoa-marching-cubes:latest .
docker push jdools05/aoa-marching-cubes:latest
```

Apply the manifest:

```bash
kubectl apply -f k8s/deployment.yaml
kubectl rollout status deployment/aoa-marching-cubes -n default
```

When pushing a new image to the same `latest` tag, restart the deployment so Kubernetes creates a new pod and pulls the updated image:

```bash
kubectl rollout restart deployment/aoa-marching-cubes -n default
kubectl rollout status deployment/aoa-marching-cubes -n default
```

The ingress is configured for `aoa-marching-cubes.jdools.com` through the cluster's Traefik ingress class.
