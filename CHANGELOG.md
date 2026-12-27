# Changelog

## [0.3.1](https://github.com/edlsh/cua-core/compare/v0.3.0...v0.3.1) (2026-12-27)


### Bug Fixes

* keep desktop tools working in resumed sessions ([c98c1de](https://github.com/edlsh/cua-core/commit/c98c1ded3ad8bf400d52e65627c716b10a0124f7))

## [0.3.0](https://github.com/edlsh/cua-core/compare/v0.2.3...v0.3.0) (2026-12-27)


### ⚠ BREAKING CHANGES

* requires CuaDriver.app 0.87. The driver SDK refuses to connect to an app with a different contract version. from_zoom is no longer accepted on click and drag steps, because the driver removed zoom.

### Features

* support CUA driver 0.87 ([bd0c9d1](https://github.com/edlsh/cua-core/commit/bd0c9d18fd741b4fabe0c7381bdd538a273f2c5f))


### Bug Fixes

* **deps:** update the CUA driver SDK to 0.83.0 ([3b73450](https://github.com/edlsh/cua-core/commit/3b73450d9f06b80638f53827a91c4f80fed0114d))
* **deps:** update the CUA driver SDK to 0.85.0 ([bb12d7d](https://github.com/edlsh/cua-core/commit/bb12d7d4f8e2289154a30241c283a5c07934a97c))

## [0.2.3](https://github.com/edlsh/cua-core/compare/v0.2.2...v0.2.3) (2026-12-12)


### Bug Fixes

* **deps:** update the CUA driver SDK and sharp ([6cda6d9](https://github.com/edlsh/cua-core/commit/6cda6d9d9f53875b7a8561eb437778178a91f7c4))
* keep desktop batch targets stable and mask secure input ([a2130f7](https://github.com/edlsh/cua-core/commit/a2130f7c44ca4ba31055c0e6ba9f351ac5f5e217))

## [0.2.2](https://github.com/edlsh/cua-core/compare/v0.2.1...v0.2.2) (2026-12-07)


### Bug Fixes

* retain desktop controls across cold reads and state diffs ([b258aa4](https://github.com/edlsh/cua-core/commit/b258aa43c22b7b9bef32407227703916a3fa75b5))

## [0.2.1](https://github.com/edlsh/cua-core/compare/v0.2.0...v0.2.1) (2026-11-28)


### Bug Fixes

* drop os restriction so non-macOS CI can install @edlsh/cua-core ([1d0d0ab](https://github.com/edlsh/cua-core/commit/1d0d0abee2e5be3bb9825e3048e0f5240600944b))

## [0.2.0](https://github.com/edlsh/cua-core/compare/v0.1.0...v0.2.0) (2026-11-28)


### Features

* extract @edlsh/cua-core shared macOS desktop automation core ([c2ffdcb](https://github.com/edlsh/cua-core/commit/c2ffdcbb133c50d079d83d1ff96a0c0fbfdb4643))
