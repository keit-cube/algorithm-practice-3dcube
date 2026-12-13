# Cube Practice – Mobile cube layout and combo turns

## Included files

- `index.html` – responsive UI, settings dialog, and move buttons
- `cube-app.js` – offline cube state, rendering, animation, and practice logic
- `service-worker.js` – offline cache (v11)
- `manifest.webmanifest` – installable web app metadata
- `algorithm_import_template.csv` – CSV import example
- `README.md` – this file

## Changes in this version

### Smartphone layout
- The cube drawing area is enlarged.
- The operation history is placed to the right of the cube drawing area in a narrow, vertically scrollable column.
- The scramble button is placed immediately to the left of “完成状態に戻す” in the cube panel header.
- The 2×2×2 / 3×3×3 mode selector has been moved to the top-right Settings dialog.

### Multi-move buttons
Eight finger-trick buttons have been added below the six face-turn groups:

| Button | Sequence |
|---|---|
| 左セクシー | `L' U' L U` |
| 左逆セクシー | `U' L' U L` |
| 右セクシー | `R U R' U'` |
| 右逆セクシー | `U R U' R'` |
| 左スレッジ | `L F' L' F` |
| 左ヘッジ | `F' L F L` |
| 右スレッジ | `R' F R F'` |
| 右ヘッジ | `F R' F' R` |

Each button enqueues its four individual moves in order. The normal turn animation, operation history, and completion check are used for every move.

## Update on GitHub Pages

1. Extract the ZIP.
2. Upload all six files to the root of the existing repository.
3. Replace files with matching names.
4. Commit the changes.
5. Reload the GitHub Pages site. If an old cached version remains, close and reopen the site or clear the site's cache in the browser.

Algorithm and cube settings use the existing localStorage keys and are preserved in the same browser profile.

## Notes

- No external JavaScript libraries or CDNs are required.
- GitHub Pages requires an online first visit; after the service worker has cached the app, it can be reopened offline in the same browser.
