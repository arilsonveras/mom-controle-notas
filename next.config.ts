import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep PDF.js external so its Node.js build resolves from node_modules.
  serverExternalPackages: ["pdfjs-dist"],
  // PDF.js loads its worker through a runtime dynamic import, which Next's
  // output-file tracer cannot infer. Explicitly ship it with this API route.
  outputFileTracingIncludes: {
    "/api/analyze-pdf": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
};

export default nextConfig;
