import type { ExpoConfig } from 'expo/config';

const version = process.env.MOBILE_APP_VERSION_NAME?.trim() || '1.0.0';
const parsedVersionCode = Number.parseInt(
  process.env.MOBILE_APP_VERSION_CODE ?? '1',
  10,
);
const versionCode =
  Number.isInteger(parsedVersionCode) && parsedVersionCode > 0
    ? parsedVersionCode
    : 1;
const enableOtaUpdates = process.env.MOBILE_APP_ENABLE_OTA === 'true';

const config: ExpoConfig = {
  name: '说书人手札',
  slug: 'storytellers-folio',
  scheme: 'botcfolio',
  version,
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  backgroundColor: '#F6F6F3',
  runtimeVersion: {
    policy: 'appVersion',
  },
  updates: {
    enabled: enableOtaUpdates,
    ...(enableOtaUpdates
      ? { url: 'https://botc-replayer.top/api/app/ota/manifest' }
      : {}),
    checkAutomatically: 'NEVER',
    fallbackToCacheTimeout: 0,
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'top.botcreplayer.app',
  },
  android: {
    package: 'top.botcreplayer.app',
    versionCode,
    softwareKeyboardLayoutMode: 'resize',
    edgeToEdgeEnabled: true,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#F6F6F3',
    },
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          {
            scheme: 'https',
            host: 'botc-replayer.top',
            pathPrefix: '/s/',
          },
          {
            scheme: 'https',
            host: 'botc-replayer.top',
            pathPrefix: '/u/',
          },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  androidNavigationBar: {
    backgroundColor: '#FFFFFF',
    barStyle: 'dark-content',
  },
  web: {
    bundler: 'metro',
    output: 'single',
  },
  plugins: [
    'expo-secure-store',
    'expo-sqlite',
    [
      'expo-image-picker',
      {
        photosPermission: '允许访问相册以插入复盘图片、更换头像或导入战绩截图',
      },
    ],
  ],
};

export default config;
