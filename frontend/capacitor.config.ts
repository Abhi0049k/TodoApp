import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.focusflow.app',
  appName: 'FocusFlow',
  webDir: 'dist',
  server: {
    // Allow HTTP LAN sync to your Mac desktop app on local Wi-Fi
    cleartext: true,
    androidScheme: 'http',
  },
};

export default config;
