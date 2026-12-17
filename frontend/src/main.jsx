import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";
import "./buy-extra.css";
import "./responsive.css"; // must stay last: screen-size adjustments override the base styles

createRoot(document.getElementById("root")).render(<App />);
