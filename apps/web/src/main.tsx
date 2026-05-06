import React from "react";
import ReactDOM from "react-dom/client";
import { keycloak } from "./keycloak";
import { App } from "./App";
import "./index.css";

async function bootstrap() {
  const authenticated = await keycloak.init({
    onLoad: "check-sso",
    pkceMethod: "S256",
    checkLoginIframe: false,
  });

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App authenticated={authenticated} />
    </React.StrictMode>,
  );
}

bootstrap();
