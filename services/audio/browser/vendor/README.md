# Bundled VAD provenance

`libfvad.wasm` is the unmodified WebRTC/libfvad WebAssembly artifact from
`@ozymandiasthegreat/vad@2.0.7`, https://registry.npmjs.org/@ozymandiasthegreat/vad/-/vad-2.0.7.tgz.
The archive was verified against registry SRI before extracting; no package scripts ran.

- Archive SRI: `sha512-a7MCJ/8ohhyjDFBAktVJsEA9tUwB7Le2+SpKrZp0sFhKyvdFyxZDI6G0PZHCxlFChHvyH+yK7PpKEdov7wEH8g==`
- WASM SHA-256: `3fadafc9c5c1c3117d0178ae631484c6dabc72e0f8742b95c370cd39f46cf171`
- Sources: https://github.com/OzymandiasTheGreat/libfvad-wasm and https://github.com/dpirch/libfvad
- The WebRTC/libfvad binary license is BSD-3-Clause; LICENSE, AUTHORS and PATENTS are retained beside it. The npm metadata's MIT label is not substituted for the binary's actual license.

ABE uses its own small adapter, fixed scratch allocation, mode 2 and 20 ms frames.
This is a binary speech classifier, not a probability estimator or speaker identifier.
The compiled memory starts at 16 MiB. It has no imported host functions or network capability.
It is bundled application code: no on-demand model download, installer, cloud endpoint or hidden runtime acquisition.
The packaging repository is archived; updates require deliberate provenance, hash and regression review.
