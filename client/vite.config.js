import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { validateFrontendBuild } from './config/frontendDeployment.mjs';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (command === 'build') {
    validateFrontendBuild(env);
  }
  return {
    devtools: false,
    plugins: [react()],
  };
});
