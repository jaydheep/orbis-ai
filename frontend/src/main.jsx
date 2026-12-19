import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";
import "./buy-extra.css";
import "./responsive.css"; // screen-size adjustments override the base styles
import "./nav.css"; // navigation dock and More menu
import "./i18n.css"; // language button, translation toast and settings, last so it wins

createRoot(document.getElementById("root")).render(<App />);
