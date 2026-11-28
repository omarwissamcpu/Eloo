# Test-only signing key

`debug.keystore` is Android's standard public debug key (passwords `android`).
It is used ONLY by the `preview` build profile, for test APKs installed by hand.

The store (production) build must use a private upload key kept on Expo,
never this one. Create it with `eas credentials` before the first store upload.
