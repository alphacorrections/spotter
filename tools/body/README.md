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
