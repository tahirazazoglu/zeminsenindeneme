import { StyleSheet, View } from 'react-native'

export function CourtLines({ tennis = false }: { tennis?: boolean }) {
  return <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={styles.court}>
    <View style={styles.halfway} />
    {tennis ? <>
      <View style={[styles.alley, styles.topAlley]} />
      <View style={[styles.alley, styles.bottomAlley]} />
      <View style={styles.serviceBoxes} />
    </> : <>
      <View style={styles.circle} />
      <View style={[styles.penalty, styles.left]} />
      <View style={[styles.penalty, styles.right]} />
    </>}
  </View>
}

const line = '#4c7261'
const styles = StyleSheet.create({
  court: {
    position: 'absolute', width: 173, height: 104, top: 12, right: -37,
    transform: [{ rotate: '-20deg' }], borderWidth: 1, borderColor: line,
  },
  halfway: { position: 'absolute', top: 0, bottom: 0, left: '50%', borderLeftWidth: 1, borderColor: line },
  circle: { position: 'absolute', width: 36, height: 36, left: '50%', top: '50%', marginLeft: -18, marginTop: -18, borderRadius: 18, borderWidth: 1, borderColor: line },
  penalty: { position: 'absolute', top: 23, bottom: 23, width: 25, borderWidth: 1, borderColor: line },
  left: { left: 0 },
  right: { right: 0 },
  alley: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderColor: line },
  topAlley: { top: 12 },
  bottomAlley: { bottom: 12 },
  serviceBoxes: { position: 'absolute', top: 12, bottom: 12, left: 40, right: 40, borderWidth: 1, borderColor: line },
})
