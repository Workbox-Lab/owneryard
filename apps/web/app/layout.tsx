import { PRODUCT_NAME } from "@tallyhand/config/product";
import { ShellNav } from "@tallyhand/web-ui";
import type { ReactNode } from "react";

import { WebProviders } from "./providers";

import "@tallyhand/ui-library/styles.css";
import "@tallyhand/web-ui/styles.css";

export const metadata = {
  title: PRODUCT_NAME,
};

/** The shell around the prompt, the inbox, and settings. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WebProviders>
          <div className="shell">
            <ShellNav productName={PRODUCT_NAME} />
            {children}
          </div>
        </WebProviders>
      </body>
    </html>
  );
}
