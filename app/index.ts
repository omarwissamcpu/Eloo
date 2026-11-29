// Must stay the first import: on Android it keeps timers running for Android Auto
// while the phone is locked (no-op on other platforms).
import './src/car/timers';
import { registerRootComponent } from 'expo';

import App from './App';
import { registerCar } from './src/car/register';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);

// Android Auto: eloo's map and turn-by-turn on the car screen.
registerCar();
