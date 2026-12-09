import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  devtools: false,
  plugins: [react()],
});