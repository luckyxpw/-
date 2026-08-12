# Third-Party Notices

HBG Life Simulation's original code and documentation are distributed under the repository's MIT License. The following software and services are external dependencies and are not relicensed by that MIT License.

Project repository: <https://github.com/luckyxpw/life-script>

This repository is an independent, unofficial workflow package. The name describes the workflow style and does not imply endorsement by any creator or service provider. No third-party logo, source media, music, or identifiable sample story is bundled.

## HyperFrames

- Project: HyperFrames by HeyGen
- Upstream: <https://github.com/heygen-com/hyperframes>
- License: Apache License 2.0
- Relationship: external CLI/runtime dependency; this repository does not bundle HyperFrames source or binaries.

Users who redistribute HyperFrames or vendor any part of it must retain its upstream license and notices and comply with Apache-2.0. Installing this Skill must not overwrite or claim ownership of an existing HyperFrames installation.

## FFmpeg and FFprobe

- Project: <https://ffmpeg.org/>
- License: LGPL or GPL depending on the selected build and enabled components.
- Relationship: external command-line dependency used for media inspection, transforms, audio processing and encoding.

The user is responsible for the license terms of the exact FFmpeg build they install or redistribute.

## Edge TTS client and service

- Client project: `edge-tts`
- Relationship: external Python package and network speech service used to produce narration and subtitle timing.

The client package license and the service provider's current terms and privacy policy apply independently. Narration text is transmitted to the service during generation.

## GSAP

- Project: <https://gsap.com/>
- Relationship: HyperFrames compositions may load or use GSAP for deterministic animation.

The applicable GSAP license and terms depend on the version and distribution method. Do not assume this repository's MIT License covers GSAP.

## Node.js and Python

Node.js and Python are external runtimes. Their respective licenses apply to the installed distributions. This repository does not distribute those runtimes by default.

## Image generation providers

ImageGen and OpenAI-compatible Images APIs are external capabilities and services. Model/provider terms, acceptable-use rules, data handling, output ownership terms, rate limits and account charges apply. This repository does not include model weights or API credentials.

## Optional components

Docker, Whisper/whisper.cpp, Kokoro TTS, MusicGen, PyTorch, Transformers and their model files are optional and are not installed by default. Each retains its own license, notices and model-use terms. Review those terms before explicitly enabling an optional component.

This notice is informational and is not legal advice. When adding, vendoring or redistributing a third-party component, update this file and include every license or NOTICE file required by that component.
