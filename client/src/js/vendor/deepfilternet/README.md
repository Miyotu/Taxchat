# DeepFilterNet3 ("Güçlü" gürültü engelleme)

Dosyalar `@workadventure/noise-suppression` 0.2.0 paketinden değiştirilmeden alındı (`dist/deepfilternet.js`,
`dist/assets/deepfilternet-worklet-processor.js`, `dist/assets/deepfilternet/`). Paketin geri kalanı kullanılmıyor.
Model ve WASM burada durur, dışarıdan bir şey indirilmez. Yalnızca "Güçlü" seçiliyken yüklenir (`../../peer-mesh.js`).

- Paket: MIT (`LICENSE-workadventure.txt`), https://github.com/workadventure/noise-suppression
- DeepFilterNet ve modeli: MIT veya Apache-2.0 (`LICENSE-deepfilternet-MIT.txt`), https://github.com/Rikorose/DeepFilterNet
