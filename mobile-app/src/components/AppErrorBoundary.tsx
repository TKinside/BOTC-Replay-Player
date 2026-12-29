import React from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export interface AppErrorBoundaryProps {
  children: React.ReactNode;
  onRetry?: () => void;
  onRetrySkipIntro?: () => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
  source: 'render' | 'global' | null;
}

interface ReactNativeErrorUtils {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
}

function formatErrorObject(raw: unknown): Error {
  if (raw instanceof Error) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return new Error(raw);
  }
  try {
    return new Error(JSON.stringify(raw));
  } catch {
    return new Error(String(raw));
  }
}

/**
 * Pure React Native root error boundary (zero SVG, Lucide, SafeArea, or Animated dependencies).
 * Catches synchronous React render errors and uncaught global JS errors so release builds
 * display a readable diagnostic report instead of collapsing into a silent white screen.
 */
export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  private prevGlobalHandler: ((error: unknown, isFatal?: boolean) => void) | undefined;
  private installedGlobalHandler = false;

  override state: AppErrorBoundaryState = {
    error: null,
    componentStack: null,
    source: null,
  };

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      error,
      source: 'render',
    };
  }

  override componentDidMount(): void {
    const errorUtils = (
      globalThis as { ErrorUtils?: ReactNativeErrorUtils }
    ).ErrorUtils;
    if (
      errorUtils &&
      typeof errorUtils.getGlobalHandler === 'function' &&
      typeof errorUtils.setGlobalHandler === 'function'
    ) {
      const previous = errorUtils.getGlobalHandler();
      this.prevGlobalHandler = previous;
      this.installedGlobalHandler = true;
      errorUtils.setGlobalHandler((rawErr: unknown, isFatal?: boolean) => {
        if (isFatal !== false && !this.state.error) {
          const normalized = formatErrorObject(rawErr);
          this.setState({
            error: normalized,
            componentStack: null,
            source: 'global',
          });
        }
        if (typeof previous === 'function') {
          try {
            previous(rawErr, isFatal);
          } catch {
            // Do not let downstream error reporters mask the diagnostic UI.
          }
        }
      });
    }
  }

  override componentWillUnmount(): void {
    if (!this.installedGlobalHandler) return;
    const errorUtils = (
      globalThis as { ErrorUtils?: ReactNativeErrorUtils }
    ).ErrorUtils;
    if (errorUtils && typeof errorUtils.setGlobalHandler === 'function') {
      errorUtils.setGlobalHandler(this.prevGlobalHandler ?? (() => {}));
    }
    this.installedGlobalHandler = false;
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.setState({
      error,
      componentStack: info.componentStack ?? null,
      source: 'render',
    });
  }

  private handleRetry = (): void => {
    this.setState({ error: null, componentStack: null, source: null });
    this.props.onRetry?.();
  };

  private handleRetrySkipIntro = (): void => {
    this.setState({ error: null, componentStack: null, source: null });
    this.props.onRetrySkipIntro?.();
  };

  override render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const errName = this.state.error.name || 'Error';
    const errMessage = this.state.error.message || '未知运行时异常';
    const errStack = this.state.error.stack || '';
    const componentStack = this.state.componentStack || '';
    const sourceLabel = this.state.source === 'global' ? '全局脚本错误' : '界面渲染异常';
    const diagnosticText = [
      `[${sourceLabel}] ${errName}: ${errMessage}`,
      `Platform: ${Platform.OS} ${String(Platform.Version ?? '')}`,
      errStack ? `\nStack:\n${errStack}` : '',
      componentStack ? `\nComponent Stack:\n${componentStack}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return (
      <View style={styles.root}>
        <StatusBar barStyle="dark-content" backgroundColor="#F6F6F3" />
        <View style={styles.card}>
          <View style={styles.leftBar} />
          <View style={styles.content}>
            <Text style={styles.title}>界面加载异常</Text>
            <Text style={styles.subtitle}>
              请将下方诊断信息截图反馈，以便快速定位问题。
            </Text>

            <ScrollView
              style={styles.logBox}
              contentContainerStyle={styles.logContent}
            >
              <Text selectable style={styles.logText}>
                {diagnosticText}
              </Text>
            </ScrollView>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重新加载"
                onPress={this.handleRetry}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text style={styles.primaryBtnText}>重新加载</Text>
              </Pressable>

              {this.props.onRetrySkipIntro ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="跳过开场重试"
                  onPress={this.handleRetrySkipIntro}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text style={styles.secondaryBtnText}>跳过开场重试</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F6F6F3',
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 20 : 56,
    paddingBottom: 24,
    justifyContent: 'center',
  },
  card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#0B0C10',
    borderRadius: 2,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  leftBar: {
    width: 3,
    backgroundColor: '#C81D2B',
  },
  content: {
    flex: 1,
    padding: 16,
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    color: '#0B0C10',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#444852',
  },
  logBox: {
    backgroundColor: '#F6F6F3',
    borderWidth: 1,
    borderColor: 'rgba(11, 12, 16, 0.16)',
    borderRadius: 2,
    maxHeight: 340,
  },
  logContent: {
    padding: 10,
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
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: '#1434EA',
    borderWidth: 1,
    borderColor: '#1434EA',
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#0B0C10',
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0B0C10',
  },
  pressed: {
    opacity: 0.78,
  },
});
