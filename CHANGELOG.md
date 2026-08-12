# Changelog

All notable changes to this project will be documented in this file. The format follows Keep a Changelog, and releases use Semantic Versioning.

## [1.0.0] - 2026-08-13

### Added

- Cross-platform prerequisite doctor and consent-gated installer design.
- Reuse-first dependency policy so compatible HyperFrames and system tools are not reinstalled.
- Managed install manifest, dry-run planning, staged updates and ownership-aware uninstall documentation.
- Detailed Chinese installation, workflow, dependency, approval, privacy and troubleshooting guides.
- CI coverage for Windows, macOS and Linux syntax, doctor dry-run, repository integrity and script-approval regression tests.
- Redacted doctor output by default, with no telemetry and no network update checks during diagnosis.

### Changed

- The complete final script is now a mandatory approval checkpoint before anchor, narration, storyboard or scene generation.
- Script approval is bound to exact `SCRIPT.md` bytes with SHA-256; any edit invalidates downstream production.
- Docker, Whisper, Kokoro TTS and MusicGen are explicitly optional and skipped by default.
- HyperFrames is treated as a reusable external Apache-2.0 dependency instead of part of the MIT-licensed Skill.

### Security

- Documented Edge TTS and ImageGen network data flows, credential boundaries and public-repository exclusions.
- Added staging, rollback and manifest ownership enforcement for installation and updates. Tagged releases publish named project archives and `SHA256SUMS.txt`; the checksum covers those assets rather than GitHub's automatic source downloads, and the installer itself does not download or verify them.
