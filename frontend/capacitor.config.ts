import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.abhi0049k.focusflow',
  appName: 'FocusFlow',
  webDir: 'dist',
  ios: {
    contentInset: 'never',
  },
  server: {
    // Allow HTTP LAN sync to your desktop app on local Wi-Fi
    cleartext: true,
    androidScheme: 'http',
  },
};

export default config;
