# The body model

`assets/body/atlas-1.bin` is the 3D body the Body screen draws: about 200,000 triangles of skin, muscle,
bone and organs in one 0.9 MB file, fetched only when the screen is opened.

## Where it comes from

The anatomy is **BodyParts3D** by the Database Center for Life Science (DBCLS), Japan: one adult male
reference body, every structure a separate mesh.

- Most parts are from release 4.0, as packaged by the open `ashemag/human-atlas` project
  (`public/models/atlas.json` and `body-*.bin`, commit `1c38bf35`).
- That package has no lats, abs, lungs, liver or jaw muscles. Those ten parts are from release 3.0,
  as mirrored by `Kevin-Mattheus-Moerman/BodyParts3D` (`assets/BodyParts3D_data/stl/FMA<id>.stl`).
  The ids are listed in `groups.mjs`.

Credit, shown in the app and required by the licence:

> BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International

See `assets/body/NOTICE.md` for the licence notes on the built file.

## What the build does

`node tools/body/build-atlas.mjs --src <human-atlas models dir> --stl <3.0 stl dir> --modules <dir with node_modules/meshoptimizer>`

1. Picks the parts the app needs and sorts them into the groups you can tap (`groups.mjs`). Paired parts keep
   the right side only; the phone mirrors it.
2. Keeps the outside of the skin, and smooths the groin so the shell is a plain mannequin.
3. Thins every part to an even triangle density (meshoptimizer).
4. Finds the joints and measures the reference body the way a tape would (neck, shoulders, chest, waist, hips,
   thigh, calf, arm, forearm), and the way a photo would (its outline from the front and side).
5. Works out which limb each point rides on, for fitting the model to a person.
6. Bakes soft shading (how open each point is to the light around it).
7. Packs it: 16-bit positions, 8-bit normals and shading, one byte each for group and limb, gzip.

The file format is read by `parseAtlas` in `src/app/body3d.js`. If the format changes, bump the number in
the file name so phones do not mix an old file with new code.

The build takes about 20 seconds. The source meshes are not kept in this repository (about 60 MB).

## The photo scan's reference

A photo scan gives widths as shares of the person's height. To turn those into "how much wider than the
model", the app compares them with the model's own outline read by the same scanner
(`src/data/scan-ref.json`). Whatever the scanner does consistently then cancels out.

`node tools/body/calibrate-scan.mjs` rebuilds that file: it opens the app in headless Chromium, draws the
reference body as a photo (plain wall, skin tone), and runs the real scan on it. Run it again whenever
`atlas-1.bin`, the files in `assets/scan/`, or the measuring code in `src/engine/bodyscan.mjs` change.

- `--check` prints how well it then reads two bodies of known shape (no file is written).
  Last run: trunk and leg widths within 5% of what was drawn, depths within 6%.
- `--fixtures tests/e2e/fixtures` saves the front and side pictures the browser tests use
  (`body-front.jpg`, `body-side.jpg`: the model drawn with waist x1.25, hips x1.12, shoulders x1.04).
  They are pictures of the model, so the notice in `assets/body/NOTICE.md` covers them too.

Arms and neck are not read from photos. On bodies of known shape the arm width came out up to 25% off
(an arm against the body has no outline of its own), so those follow body weight or a tape. The thigh's
depth is not read from the side photo either: the hands hang in front of it.

All of this was checked on drawings of the model, in Chromium. It has not been checked on photos of people.
