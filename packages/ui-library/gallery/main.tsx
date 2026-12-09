import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Gallery } from "../src/gallery.js";
import "../src/styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Gallery root is missing");
}

createRoot(root).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
);
