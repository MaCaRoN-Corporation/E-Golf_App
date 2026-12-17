import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.macaron.egolfapp',
  appName: 'E-Golf App',
  webDir: 'www',
  plugins: {
    // App sombre : icônes claires dans les barres du système ; les marges viennent de env(safe-area-inset-*).
    SystemBars: { style: 'DARK' },
  },
};

export default config;
