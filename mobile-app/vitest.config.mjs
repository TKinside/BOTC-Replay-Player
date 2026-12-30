import path from 'node:path';

const rootSrcDir = path.resolve(import.meta.dirname, '../src');

export default {
  root: import.meta.dirname,
  resolve: {
    alias: {
      '@': rootSrcDir,
      '@core': rootSrcDir,
      'react-native': 'react-native-web',
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
};
