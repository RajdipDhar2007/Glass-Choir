# Credits

## The voice

Glass Choir is built on **[CHIMERA](https://github.com/jamesondh/chimera-vocal-synth)** by **Jameson Hodge** ([chimera.audio](https://www.chimera.audio/)), MIT licence, copyright (c) 2026 Jameson Hodge.

These parts come from CHIMERA:

- the whole voice engine in `crates/`: the airway, the vocal folds, the animals, the mouth sounds, the languages, and its tests
- the browser side of it in `src/wasm`, `src/worklet`, `src/audio/AudioEngine.ts`, and most of `src/voice` and `src/song`, adapted here
- the demo songs, and most of the tests in `tests/`

These parts are new in Glass Choir: the chapel, the glass singers and animals, the picture and its light, the choir and its harmony, the rooms, the rose window drum machine, WAV and parts export, share links, and the whole interface.

## Models, textures and letters

| What | From | Licence |
|---|---|---|
| Singer's head, face shapes, gums and teeth | [ICT-FaceKit](https://github.com/USC-ICT/ICT-FaceKit), USC Institute for Creative Technologies | MIT |
| Songbird | [Huge red robin](https://sketchfab.com/3d-models/1f38b9dfc95f4182a392ee18012aac03) by Johan Stringer | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Seal | [Dotted White Seal](https://sketchfab.com/3d-models/676115a924214e8289b9e03fb9b9a4ab) by Kugatsu Tsukai 3D Models Hub | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Alligator | [An Alligator](https://sketchfab.com/3d-models/4843cb827f1c4accabc80d0b9c6da82d) by Cartawampus | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Elephant | [Carved wooden elephant](https://polyhaven.com/a/carved_wooden_elephant), Poly Haven | CC0 |
| Cat | [Concrete cat statue](https://polyhaven.com/a/concrete_cat_statue), Poly Haven | CC0 |
| Stone, plaster, floor and wood | [Poly Haven](https://polyhaven.com): sandstone_blocks_08, beige_wall_001, checkered_pavement_tiles, dark_wood | CC0 |
| Letters | Grenze, Grenze Gotisch, Alegreya Sans, Gentium Book Plus | SIL Open Font License |

The models were rebuilt as single closed skins of glass, simplified and rescaled. The sperm whale, the chapel and its stained glass were made for this project.

## Words

- English pronunciations: the CMU Pronouncing Dictionary ([licence](public/data/CMUDICT-LICENSE.txt))
- Mandarin readings: pinyin-data and phrase-pinyin-data by mozillazg, MIT ([licence](public/data/MANDARIN-PINYIN-LICENSE.txt))

## Libraries

[three.js](https://threejs.org), [React](https://react.dev), [zustand](https://github.com/pmndrs/zustand) and [Vite](https://vite.dev), all MIT.
