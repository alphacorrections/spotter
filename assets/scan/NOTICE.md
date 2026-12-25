# Photo scan: the pose model

These files are **MediaPipe Pose** (the `@mediapipe/pose` package, version 0.5.1675469404), by Google,
under the Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0

They run in the browser, on the phone. The Body screen fetches them the first time someone taps
"Scan from photos" (about 16 MB) and uses them to find the joints and the outline of the person in a photo.
The photo is not uploaded or stored; see `src/app/v-bodyscan.js`.

Unchanged from the package. The service worker does not keep these files (`sw.js`), so they do not
fill the app's offline storage.
