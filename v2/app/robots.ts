import type { MetadataRoute } from "next";

/** Closed beta: disallow all crawling. Served as /robots.txt. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
