import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App.tsx";
import "./index.css";

if (typeof window !== "undefined") {
  let refreshing = false;
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      void updateSW(true);
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Check for new deployments when returning to app or every 30 minutes
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
          void registration.update().catch(() => {});
        }
      });
      window.setInterval(() => {
        void registration.update().catch(() => {});
      }, 30 * 60 * 1000);
    },
    onRegisterError(err) {
      console.warn("PWA servis çalışanı kaydedilemedi:", err);
    },
  });
}

createRoot(document.getElementById("root")!).render(<App />);
