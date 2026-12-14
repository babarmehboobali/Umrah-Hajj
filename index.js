// v11.2.0 hotfix: Hermes polyfills (crypto.getRandomValues, TextDecoder, …) MUST load before
// expo-router pulls in any screen/engine that imports @noble/* (which snapshots globalThis.crypto).
import './src/polyfills';
// v11.3.0: saved theme must be applied before any StyleSheet.create runs.
import './src/theme/themeBootstrap';
// Review C05: the mesh foreground service restarts the engine headless after Android kills the process.
import { AppRegistry } from 'react-native';
AppRegistry.registerHeadlessTask('UmrahMeshResume', () => require('./src/engines/headlessResume').default);
import 'expo-router/entry';
