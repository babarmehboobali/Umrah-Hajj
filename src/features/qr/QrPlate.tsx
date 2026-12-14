import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { PlatinumTheme } from '@/theme/platinumTheme';

/** Renders a QR or a clear pending/error state so "My QR" never looks empty. */
export function QrPlate({
  value,
  size = 180,
  testID = 'qr-plate',
  pendingLabel = 'Preparing your QR…',
  errorLabel = "Couldn't draw the QR. Use Share instead.",
}: {
  value: string | null | undefined;
  size?: number;
  testID?: string;
  pendingLabel?: string;
  errorLabel?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!value) {
    return (
      <View style={styles.box} testID={`${testID}-pending`}>
        <Text style={styles.msg}>{pendingLabel}</Text>
      </View>
    );
  }
  if (failed) {
    return (
      <View style={styles.box} testID={`${testID}-error`}>
        <Text style={styles.msg}>{errorLabel}</Text>
      </View>
    );
  }
  return (
    <View style={styles.frame} testID={testID}>
      <QRCode
        value={value}
        size={size}
        backgroundColor="#FFFFFF"
        color="#000000"
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    padding: 12,
    borderRadius: 12,
  },
  box: {
    alignSelf: 'center',
    minHeight: 80,
    padding: 16,
    justifyContent: 'center',
  },
  msg: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, textAlign: 'center' },
});
