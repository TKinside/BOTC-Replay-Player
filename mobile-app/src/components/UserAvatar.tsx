import React, { useMemo, useState } from 'react';
import {
  Image,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { extractAvatarMonogram } from '@/lib/socialContent';
import { resolveImageUri } from '../core/mobileImagePicker';
import { COLORS, FONTS, RADII } from '../theme/gothicTarot';
import { ClocktowerCrestIcon } from './TarotPrimitives';

export interface UserAvatarProps {
  size?: number;
  avatarUrl?: string | null;
  serverBaseUrl?: string | null;
  displayName?: string | null;
  handle?: string | null;
  borderColor?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Constructivist Geometry user avatar (0-2px architectural square frame).
 * Resolves relative server URLs and gracefully falls back to a crisp monogram
 * or Clocktower crest when no image URL is set or image loading fails.
 */
export function UserAvatar({
  size = 44,
  avatarUrl,
  serverBaseUrl,
  displayName,
  handle,
  borderColor = COLORS.hairline,
  testID,
  style,
}: UserAvatarProps) {
  const resolvedUri = useMemo(
    () => resolveImageUri(avatarUrl, serverBaseUrl),
    [avatarUrl, serverBaseUrl],
  );
  const [failedUri, setFailedUri] = useState<string | null>(null);

  const showImage = Boolean(resolvedUri && failedUri !== resolvedUri);
  const hasIdentityText =
    Boolean(displayName && displayName.trim().length > 0) ||
    Boolean(handle && handle.trim().length > 0);
  const monogram = useMemo(
    () =>
      hasIdentityText
        ? extractAvatarMonogram(displayName, handle)
        : '',
    [displayName, handle, hasIdentityText],
  );
  const fontSize = Math.max(12, Math.round(size * 0.42));

  return (
    <View
      testID={testID}
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderColor,
        },
        style,
      ]}
    >
      {showImage && resolvedUri ? (
        <Image
          testID={testID ? `${testID}-image` : undefined}
          source={{ uri: resolvedUri }}
          resizeMode="cover"
          onError={() => setFailedUri(resolvedUri)}
          style={styles.image}
        />
      ) : hasIdentityText && monogram ? (
        <Text
          numberOfLines={1}
          style={[
            styles.monogram,
            {
              fontSize,
              lineHeight: Math.round(fontSize * 1.15),
            },
          ]}
        >
          {monogram}
        </Text>
      ) : (
        <ClocktowerCrestIcon
          size={Math.max(16, Math.round(size * 0.56))}
          color={COLORS.ink}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: RADII.sm,
    borderWidth: 1,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  monogram: {
    fontFamily: FONTS.display,
    fontWeight: '700',
    color: COLORS.ink,
    textAlign: 'center',
  },
});
