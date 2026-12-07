# ShortSuite Cloud Run Video Worker & Cloudflare R2 Production Setup

## 1. Current Local Status vs Cloud Status

- **Local FFmpeg Engine**: Implemented & tested with local FFmpeg 9.0.2, FFprobe, `@napi-rs/canvas` 30-preset overlay engine, and `@aws-sdk/client-s3`.
- **Cloud Run Worker Container (`worker/Dockerfile`)**: Authored with `node:22-bookworm-slim` + FFmpeg + FFprobe + isolated `/opt/edge-tts-venv` Python Edge TTS + CPU-only ONNX (`ONNXRUNTIME_NODE_INSTALL_CUDA=skip`) + bundled Google Font `.ttf`s + non-root `USER node` + graceful `SIGTERM` drain, concurrency limit `2`, and minimal public `/health` endpoint. **Not yet deployed** (`gcloud` and `docker` CLI are not installed locally, and GCP Project/Billing/Artifact Registry are not provisioned yet).
- **Cloudflare R2 Storage (`lib/render/r2-storage.ts`)**: Official AWS S3 SDK integration (`PutObject`, `HeadObject` SHA-256 & byte-size check, presigned GET download URLs, verified `DeleteObject`, 7-day lifecycle rule). Requires enabling R2 in the Cloudflare Dashboard and configuring real R2 credentials (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) in `.env.local` / Vercel / Google Secret Manager before cloud R2 uploads activate.

## 2. Cloudflare R2 Provisioning Steps

1. Open **Cloudflare Dashboard -> R2 Object Storage -> Enable R2** and **Create Bucket**:
   - Name: `shortsuite-exports` (Private / Public Access disabled).
2. Under **Settings -> Object lifecycle rules**, add rule:
   - Prefix: `users/` -> Delete objects after **7 days**.
3. Under **Manage R2 API Tokens -> Create API Token**:
   - Permissions: **Object Read & Write** scoped to `shortsuite-exports`.
   - Copy `Account ID`, `Access Key ID`, `Secret Access Key` into Vercel secrets and Google Secret Manager (`shortsuite-r2-account-id`, `shortsuite-r2-access-key-id`, `shortsuite-r2-secret-access-key`) alongside `R2_BUCKET_NAME=shortsuite-exports`.

## 3. Google Secret Manager & Cloud Run Deployment Steps (4 vCPU, 4 GiB RAM Baseline)

Note: Google Cloud Run bills per vCPU-second and GiB-second while active (`minScale: 0` scales to zero when idle; `cpu-throttling: false` keeps CPU active while async `/produce` and `/render` jobs finish after HTTP `202`). Estimated CPU benchmark should be measured per render once deployed.

Public HTTPS ingress (`--allow-unauthenticated` / `ingress: all`) is used only so Vercel Serverless can reach Cloud Run; all protected routes (`/synthesize`, `/produce`, `/render`) fail closed with `401` unless `Authorization: Bearer <CLOUD_RUN_API_SECRET>` matches in constant time (`crypto.timingSafeEqual`), and unauthenticated `GET /health` exposes only `{ status }`.

```bash
# 1. Authenticate & enable Cloud Run + Artifact Registry + Secret Manager + Cloud Build
gcloud auth login
gcloud config set project YOUR_GCP_PROJECT_ID
gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com

# 2. Create Docker repository & build worker image remotely via Cloud Build (respects root .dockerignore)
gcloud artifacts repositories create shortsuite --repository-format=docker --location=asia-south1
gcloud builds submit --tag asia-south1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/shortsuite/render-worker:latest -f worker/Dockerfile .

# 3. Create the 9 Google Secret Manager secrets (never pass secret values in shell history where avoidable)
# Required secret names matching worker/cloudrun.yaml:
#   shortsuite-supabase-service-role-key
#   shortsuite-cloud-run-api-secret
#   shortsuite-r2-account-id
#   shortsuite-r2-access-key-id
#   shortsuite-r2-secret-access-key
#   shortsuite-gemini-api-key
#   shortsuite-groq-api-key
#   shortsuite-pixabay-api-key
#   shortsuite-unsplash-access-key

# 4. Deploy Cloud Run service (or substitute placeholders in worker/cloudrun.yaml and use `gcloud run services replace worker/cloudrun.yaml`)
gcloud run deploy shortsuite-render-worker \
  --image asia-south1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/shortsuite/render-worker:latest \
  --region asia-south1 \
  --ingress all \
  --allow-unauthenticated \
  --no-cpu-throttling \
  --cpu 4 \
  --memory 4Gi \
  --concurrency 2 \
  --timeout 900 \
  --min-instances 0 \
  --max-instances 5 \
  --set-env-vars "NODE_ENV=production,MAX_CONCURRENT_RENDERS=2,MAX_LOCAL_RENDER_CONCURRENCY=2,SHORTSUITE_FORCE_CPU_ENCODER=true,FFMPEG_PATH=ffmpeg,FFPROBE_PATH=ffprobe,PYTHON_BINARY=/opt/edge-tts-venv/bin/python3,HF_HOME=/tmp/hf-cache,R2_BUCKET_NAME=shortsuite-exports,NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co,NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY" \
  --set-secrets "SUPABASE_SERVICE_ROLE_KEY=shortsuite-supabase-service-role-key:latest,CLOUD_RUN_API_SECRET=shortsuite-cloud-run-api-secret:latest,R2_ACCOUNT_ID=shortsuite-r2-account-id:latest,R2_ACCESS_KEY_ID=shortsuite-r2-access-key-id:latest,R2_SECRET_ACCESS_KEY=shortsuite-r2-secret-access-key:latest,GEMINI_API_KEY=shortsuite-gemini-api-key:latest,GROQ_API_KEY=shortsuite-groq-api-key:latest,PIXABAY_API_KEY=shortsuite-pixabay-api-key:latest,UNSPLASH_ACCESS_KEY=shortsuite-unsplash-access-key:latest"
```

After deployment, set `CLOUD_RUN_RENDER_URL` and `CLOUD_RUN_API_SECRET` in Vercel (Production & Preview) and `.env.local`.
