import { registerRootComponent } from 'expo';
import { installCrashCatcher } from './src/crash';

import App from './App';
import { registerCar } from './src/car/register';

// Remember JavaScript crashes so the next launch can show them (test builds).
installCrashCatcher();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);

// Android Auto: eloo's map and turn-by-turn on the car screen (started safely, after the app).
registerCar();
