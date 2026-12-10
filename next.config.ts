import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep PDF.js and its worker files in node_modules at runtime.
  // Bundling pdf.worker.mjs into a Next.js server chunk breaks PDF.js fake-worker resolution on Vercel.
  serverExternalPackages: ["pdfjs-dist"],
};

export default nextConfig;
