const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');
const sharedSrcRoot = path.resolve(workspaceRoot, 'src');
const mobileNodeModules = path.resolve(projectRoot, 'node_modules');
const workspaceNodeModules = path.resolve(workspaceRoot, 'node_modules');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];

config.resolver.nodeModulesPaths = [mobileNodeModules, workspaceNodeModules];

const pinnedPackages = new Set([
  'react',
  'react-dom',
  'react-native',
  'react-native-web',
  'react-native-svg',
  'lucide-react-native',
  'react-native-safe-area-context',
  'scheduler',
  'i18next',
]);

config.resolver.extraNodeModules = {
  react: path.resolve(mobileNodeModules, 'react'),
  'react-dom': path.resolve(mobileNodeModules, 'react-dom'),
  'react-native': path.resolve(mobileNodeModules, 'react-native'),
  'react-native-web': path.resolve(mobileNodeModules, 'react-native-web'),
  'react-native-svg': path.resolve(mobileNodeModules, 'react-native-svg'),
  'lucide-react-native': path.resolve(mobileNodeModules, 'lucide-react-native'),
  'react-native-safe-area-context': path.resolve(
    mobileNodeModules,
    'react-native-safe-area-context',
  ),
  i18next: path.resolve(mobileNodeModules, 'i18next'),
  '@core': sharedSrcRoot,
  '@': sharedSrcRoot,
};

const upstreamResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstreamResolveRequest ?? context.resolveRequest;

  if (moduleName === '@core' || moduleName.startsWith('@core/')) {
    const subpath = moduleName === '@core' ? '' : moduleName.slice('@core/'.length);
    return resolve(context, path.join(sharedSrcRoot, subpath), platform);
  }

  if (moduleName === '@' || moduleName.startsWith('@/')) {
    const subpath = moduleName === '@' ? '' : moduleName.slice('@/'.length);
    return resolve(context, path.join(sharedSrcRoot, subpath), platform);
  }

  const topPkg = moduleName.startsWith('@')
    ? moduleName.split('/').slice(0, 2).join('/')
    : moduleName.split('/')[0];

  if (pinnedPackages.has(topPkg)) {
    const pinnedContext = {
      ...context,
      originModulePath: path.join(projectRoot, 'index.ts'),
      nodeModulesPaths: [mobileNodeModules],
      disableHierarchicalLookup: true,
    };
    return resolve(pinnedContext, moduleName, platform);
  }

  return resolve(context, moduleName, platform);
};

module.exports = config;
