import type { Metadata } from "next";
import "./globals.css";
import "./club.css";
import "./team.css";
import "./offseason.css";
import "./gameday.css";
import "./atmosphere.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Gridiron GM",
  description: "Run a pro football franchise.",
  // Closed beta: keep every page out of search (with robots.txt and the
  // X-Robots-Tag header in next.config.ts).
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
