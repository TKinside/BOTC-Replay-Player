import React from 'react';
import {
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { registerRootComponent } from 'expo';

function createBootErrorFallback(error: unknown): React.ComponentType {
  const errName = error instanceof Error ? error.name : 'BootError';
  const errMessage =
    error instanceof Error ? error.message : String(error ?? '未知启动异常');
  const errStack = error instanceof Error && error.stack ? error.stack : '';
  const detailText = `${errName}: ${errMessage}\nPlatform: ${Platform.OS} ${String(Platform.Version ?? '')}${errStack ? `\n\n${errStack}` : ''}`;

  return function BootErrorFallback() {
    return React.createElement(
      View,
      { style: fallbackStyles.root },
      React.createElement(StatusBar, {
        barStyle: 'dark-content',
        backgroundColor: '#F6F6F3',
      }),
      React.createElement(
        View,
        { style: fallbackStyles.card },
        React.createElement(View, { style: fallbackStyles.bar }),
        React.createElement(
          View,
          { style: fallbackStyles.body },
          React.createElement(Text, { style: fallbackStyles.title }, '应用启动失败'),
          React.createElement(
            Text,
            { style: fallbackStyles.desc },
            '主模块加载阶段发生异常，请将以下信息截图反馈。',
          ),
          React.createElement(
            ScrollView,
            { style: fallbackStyles.logBox },
            React.createElement(
              Text,
              { selectable: true, style: fallbackStyles.logText },
              detailText,
            ),
          ),
        ),
      ),
    );
  };
}

let RootComponent: React.ComponentType;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const appMod = require('./App') as { default?: React.ComponentType };
  if (!appMod || typeof appMod.default !== 'function') {
    throw new Error('App module did not export a default React component.');
  }
  RootComponent = appMod.default;
} catch (err) {
  RootComponent = createBootErrorFallback(err);
}

registerRootComponent(RootComponent);

const fallbackStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F6F6F3',
    paddingHorizontal: 18,
    paddingTop:
      Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 20 : 56,
    paddingBottom: 24,
    justifyContent: 'center',
  },
  card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#0B0C10',
    borderRadius: 2,
    maxHeight: '86%',
    overflow: 'hidden',
  },
  bar: {
    width: 3,
    backgroundColor: '#C81D2B',
  },
  body: {
    flex: 1,
    padding: 16,
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    color: '#0B0C10',
  },
  desc: {
    fontSize: 13,
    lineHeight: 19,
    color: '#444852',
  },
  logBox: {
    backgroundColor: '#F6F6F3',
    borderWidth: 1,
    borderColor: 'rgba(11, 12, 16, 0.16)',
    borderRadius: 2,
    padding: 10,
    maxHeight: 360,
  },
  logText: {
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: 'monospace',
    }),
    fontSize: 11,
    lineHeight: 16,
    color: '#0B0C10',
  },
});
