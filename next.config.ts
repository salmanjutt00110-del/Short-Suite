import type { NextConfig } from "next";

const MEDIA_RUNTIME_INCLUDES = [
  "./assets/fonts/**",
  "./public/audio/**",
  "./node_modules/@ffmpeg-installer/**",
  "./node_modules/@ffprobe-installer/**",
  "./node_modules/@napi-rs/**",
];

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "kokoro-js",
    "onnxruntime-node",
    "@huggingface/transformers",
    "phonemizer",
    "sharp",
    "@napi-rs/canvas",
    "@ffmpeg-installer/ffmpeg",
    "@ffprobe-installer/ffprobe",
    "msedge-tts",
    "ws",
    "@aws-sdk/client-s3",
    "@aws-sdk/s3-request-presigner",
  ],
  outputFileTracingIncludes: {
    "/api/create-short/**": MEDIA_RUNTIME_INCLUDES,
    "/api/render/**": MEDIA_RUNTIME_INCLUDES,
    "/api/audio/**": MEDIA_RUNTIME_INCLUDES,
    "/api/voice/**": MEDIA_RUNTIME_INCLUDES,
    "/api/phase06/**": MEDIA_RUNTIME_INCLUDES,
    "/api/admin/**": MEDIA_RUNTIME_INCLUDES,
    "/api/health": ["./assets/fonts/**", "./node_modules/@napi-rs/**"],
  },
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/onnxruntime-node/**",
      "./node_modules/@huggingface/transformers/**",
      "./node_modules/kokoro-js/**",
      "./node_modules/phonemizer/**",
      "./node_modules/sharp/**",
      "./node_modules/@ffmpeg-installer/win32-*/**",
      "./node_modules/@ffmpeg-installer/darwin-*/**",
      "./node_modules/@ffprobe-installer/win32-*/**",
      "./node_modules/@ffprobe-installer/darwin-*/**",
      "./node_modules/@napi-rs/canvas-win32-*/**",
      "./node_modules/@napi-rs/canvas-darwin-*/**",
      "./.shortsuite-local-exports/**",
      "./worker/**",
      "./supabase/**",
      "./database/**",
      "./docs/**",
      "./logo.png",
      "./shortsuite-a-to-z-guide.pdf",
    ],
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "cdn.pixabay.com" },
      { protocol: "https", hostname: "pixabay.com" },
    ],
  },
  poweredByHeader: false,
};

export default nextConfig;
