# Changelog

## [0.2.0] — 2026-12-03

### Changed
- Scoring uses fusion-metrics 1.5.0: "All" now scores 36 metrics, including the experimental `WLC`
  (Weber local contrast around infrared targets), shown with an `exp` tag.

### Added
- The score table shows which way is better for each metric (↑ higher, ↓ lower, →0 closest to zero), read from
  `fm.DIRECTION` in the loaded package.

## [0.1.0] — 2026-12-02

First release.

### Added
- Node editor with a dataflow engine: dirty tracking, debounced scoring, save/load in the browser.
- Nodes: Image (samples, your file, URL), Weighted average, Maximum, Laplacian pyramid, Haar wavelet,
  Guided filter fusion (Li et al. 2013), PCA weights, Metrics.
- In-browser scoring with fusion-metrics 1.4.2 on Pyodide (8 common metrics or all 35).
- Templates `compare`, `classic`, `average`, linkable with `?t=`.

[0.1.0]: https://github.com/VuVietAnh2309/fusion-playground/releases/tag/v0.1.0
