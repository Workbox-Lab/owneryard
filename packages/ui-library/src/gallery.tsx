import { Renderer } from "@openuidev/react-lang";
import { PRODUCT_NAME } from "@tallyhand/config/product";
import { useState } from "react";

import { SCREEN_A, SCREEN_B, SCREEN_REST } from "./examples.js";
import { galleryHost } from "./gallery-data.js";
import { LibraryHostProvider } from "./host.js";
import { tallyhandLibrary } from "./library.js";

/** Storybook-style page. It is not the web shell. */
export function Gallery() {
  const [last, setLast] = useState("none");
  return (
    <LibraryHostProvider host={galleryHost}>
      <main className="oy-gallery">
        <header className="oy-gallery-header">
          <p className="oy-kicker">{PRODUCT_NAME}</p>
          <h1>Component gallery</h1>
          <p data-testid="last-action">Last action: {last}</p>
        </header>
        <Frame title="Invoice by chat" response={SCREEN_A} onAction={setLast} />
        <Frame
          title="November vs October"
          response={SCREEN_B}
          onAction={setLast}
        />
        <Frame
          title="The rest of the library"
          response={SCREEN_REST}
          onAction={setLast}
        />
      </main>
    </LibraryHostProvider>
  );
}

function Frame({
  title,
  response,
  onAction,
}: {
  title: string;
  response: string;
  onAction: (label: string) => void;
}) {
  return (
    <section className="oy-frame">
      <p className="oy-kicker">{title}</p>
      <Renderer.Root
        response={response}
        library={tallyhandLibrary}
        publishObservability={false}
        onAction={(event) => {
          onAction(`${event.type} ${JSON.stringify(event.params)}`);
        }}
      >
        <Renderer.Content />
        <Renderer.QueryLoading>Loading data</Renderer.QueryLoading>
        <Renderer.QueryError>
          <p role="alert">The report could not be loaded.</p>
          <Renderer.Retry>Try again</Renderer.Retry>
        </Renderer.QueryError>
      </Renderer.Root>
    </section>
  );
}
