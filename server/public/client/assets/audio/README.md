# RNNoise WASM

This folder expects a file named `rnnoise.wasm`.

The AudioWorklet at `denoise-worklet.js` will try to load it and use
the exports `rnnoise_create`, `rnnoise_process_frame`, `rnnoise_destroy`,
`malloc`, `free`, and `memory`.

If the wasm file is missing or the exports do not match, the worklet
falls back to a lightweight JS filter chain with a noise gate.
