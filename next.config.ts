import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "kokoro-js",
    "onnxruntime-node",
    "@huggingface/transformers",
    "phonemizer",
    "sharp",
    "@napi-rs/canvas",
    "@aws-sdk/client-s3",
    "@aws-sdk/s3-request-presigner",
  ],
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/onnxruntime-node/**",
      "./node_modules/@huggingface/transformers/**",
      "./node_modules/@napi-rs/**",
      "./.shortsuite-local-exports/**",
      "./assets/**",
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
