import { PRODUCT_NAME } from "@tallyhand/config/product";
import type { ReactNode } from "react";

import { ShellNav } from "./shell";

import "@tallyhand/ui-library/styles.css";
import "./globals.css";

export const metadata = {
  title: PRODUCT_NAME,
};

/** The shell around the prompt, the inbox, and settings. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <ShellNav productName={PRODUCT_NAME} />
          {children}
        </div>
      </body>
    </html>
  );
}
