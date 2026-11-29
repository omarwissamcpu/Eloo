// Android Auto is switched OFF in this build: the first Android Auto build closed on start-up
// (29 Nov), so its native part is excluded (package.json → expo.autolinking.android.exclude)
// until it is fixed and tested on its own. The car code stays in autoplay.android.tsx.
// To switch it back on: remove the exclude, re-add the material_symbols font for Android
// in app.json, and call require('./autoplay').start() here (inside try/catch, after start-up).
export function registerCar() {}
