# ShortSuite Cloud Run Video Worker & Cloudflare R2 Production Setup

## 1. Current Local Status vs Cloud Status

- **Local FFmpeg Engine**: Implemented & tested with local FFmpeg 9.0.2, FFprobe, `@napi-rs/canvas` 30-preset overlay engine, and `@aws-sdk/client-s3`.
- **Cloud Run Worker Container (`worker/Dockerfile`)**: Authored with Node 22 + FFmpeg + FFprobe + bundled Google Font `.ttf`s + graceful `SIGTERM` drain, concurrency limit `2`, and `/health` endpoint. **Not yet deployed** (`gcloud` and `docker` CLI are not installed locally, and GCP Project/Billing/Artifact Registry are not provisioned yet).
- **Cloudflare R2 Storage (`lib/render/r2-storage.ts`)**: Official AWS S3 SDK integration (`PutObject`, `HeadObject` SHA-256 & byte-size check, presigned GET download URLs, verified `DeleteObject`, 7-day lifecycle rule). Requires real R2 credentials (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) in `.env.local` / Vercel / Cloud Run secrets before cloud R2 uploads activate.

## 2. Cloudflare R2 Provisioning Steps

1. Open **Cloudflare Dashboard -> R2 Object Storage -> Create Bucket**:
   - Name: `shortsuite-exports` (Private / Public Access disabled).
2. Under **Settings -> Object lifecycle rules**, add rule:
   - Prefix: `users/` -> Delete objects after **7 days**.
3. Under **Manage R2 API Tokens -> Create API Token**:
   - Permissions: **Object Read & Write** scoped to `shortsuite-exports`.
   - Copy `Account ID`, `Access Key ID`, `Secret Access Key` into `.env.local` and Vercel/Cloud Run secrets (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME=shortsuite-exports`).

## 3. Google Cloud Run Deployment Steps (4 vCPU, 4 GiB RAM Baseline)

Note: Google Cloud Run bills per vCPU-second and GiB-second while active (`minScale: 0` scales to zero when idle; no free unlimited GPU). Estimated CPU benchmark should be measured per render once deployed.

```bash
# Authenticate & enable Cloud Run + Artifact Registry
gcloud auth login
gcloud config set project YOUR_GCP_PROJECT_ID
gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

# Create Docker repository & build worker image
gcloud artifacts repositories create shortsuite --repository-format=docker --location=asia-south1
gcloud builds submit --tag asia-south1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/shortsuite/render-worker:latest -f worker/Dockerfile .

# Deploy Cloud Run service (4 CPU, 4GiB RAM, concurrency 2, 15m timeout)
gcloud run deploy shortsuite-render-worker \
  --image asia-south1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/shortsuite/render-worker:latest \
  --region asia-south1 \
  --cpu 4 \
  --memory 4Gi \
  --concurrency 2 \
  --timeout 900 \
  --min-instances 0 \
  --max-instances 5 \
  --set-env-vars "SHORTSUITE_FORCE_CPU_ENCODER=true,MAX_CONCURRENT_RENDERS=2,R2_BUCKET_NAME=shortsuite-exports"
```

After deployment, set `CLOUD_RUN_RENDER_URL` and `CLOUD_RUN_API_SECRET` in Vercel and `.env.local`.
