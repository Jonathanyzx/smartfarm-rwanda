# SmartFarm account setup

The app supports local development without extra configuration. In production,
set `SMARTFARM_SESSION_SECRET` to the same random value (at least 32 bytes) for
every application replica. Do not commit the value to the repository.

For Kubernetes, create the secret before applying `deployment.yaml`:

```sh
kubectl create secret generic smartfarm-auth \
  --from-literal=session-secret="$(openssl rand -hex 32)"
kubectl apply -f deployment.yaml
```

Keep the secret value stable between deployments so existing sessions remain
valid. The app currently stores users and farm records as JSON under
`SMARTFARM_DATA_DIR` (default: `data`). When running multiple replicas, mount
the same persistent storage at that path for every replica; otherwise accounts
and farm records will not be shared consistently. Use a shared database/storage
backend before deploying replicas with independent local filesystems.
