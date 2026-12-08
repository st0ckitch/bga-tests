import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The repo root holds another app with its own lockfile; build only this folder.
  turbopack: { root: path.resolve(import.meta.dirname) },
  // postgres.js must run in the Node runtime, not bundled for the edge. pdfmake and fontkit (PDF
  // export, D63) are loaded from node_modules as they are, not bundled.
  serverExternalPackages: ["postgres", "pdfmake", "fontkit"],
};

export default nextConfig;
