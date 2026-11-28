import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import GlassyDashboard from "@/components/ui/glassy-dashboard";
import "@/styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode><GlassyDashboard /></StrictMode>,
);
