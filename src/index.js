import React from "react";
import ReactDOM from "react-dom/client";
import PropertyAtlas from "./components/PropertyAtlas";
import "./styles.css";

const root = ReactDOM.createRoot(document.getElementById("root"));
if (window.location.pathname === "/tour.html") {
  const show = () => root.render(<PropertyAtlas key={window.location.hash} token={window.location.hash.slice(1)} />);
  window.addEventListener("hashchange", show);
  show();
} else {
  const App = require("./App").default;
  root.render(<React.StrictMode><App /></React.StrictMode>);
}
