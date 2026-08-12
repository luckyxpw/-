# HBG Life Simulation

[简体中文详细说明](README.zh-CN.md)

HBG Life Simulation is an installable Agent Skill for producing Chinese "life simulation" narrative videos with HyperFrames. It preserves the source story, requires approval of the complete final script, locks a consistent comic character, aligns captions and storyboards to continuous narration, and verifies the encoded MP4.

This is an independent, unofficial workflow package. It does not include third-party logos, creator media, sample stories, music, model weights, or HyperFrames binaries.

## Safety-first installation

The installer runs a read-only doctor first. It reuses compatible tools already on the machine and lists only missing or incompatible required dependencies. Doctor output is redacted by default: it reports dependency status and versions without printing absolute machine paths or private environment values. It does not run telemetry or network update checks. It does not install anything until the user reviews the plan and explicitly confirms it with `--yes`.

Clone a versioned tag so the installer source cannot change between review and execution:

```bash
git clone --branch v1.0.0 --depth 1 https://github.com/luckyxpw/-.git hbg-life-simulation
cd hbg-life-simulation
```

```bash
# macOS / Linux / Git Bash
./doctor.sh
./install.sh --dry-run
./install.sh --yes
```

```powershell
# Windows PowerShell
.\doctor.ps1
.\install.ps1 -DryRun
.\install.ps1 -Yes
```

A compatible HyperFrames installation is reused. Docker, Whisper, Kokoro TTS, and MusicGen are optional and are never installed by default. See [Installation](docs/INSTALLATION.md) and [Dependencies](docs/DEPENDENCIES.md).

Tagged releases also provide the named assets `hbg-life-simulation-<tag>.zip`, `hbg-life-simulation-<tag>.tar.gz`, and `SHA256SUMS.txt`. The checksum file covers those two named assets, not GitHub's automatically generated "Source code" downloads. Verify the named archive before running its installer; cloning the immutable tag remains the simplest installation path.

## Mandatory human gates

```text
source story
  -> complete final script shown to the user
  -> explicit script approval
  -> character anchor approval
  -> opening preview approval
  -> Studio preview approval
  -> final MP4 render and QA
```

`SCRIPT_APPROVAL.json` binds approval to the exact bytes of `SCRIPT.md` with SHA-256. Any change invalidates the checkpoint. It is an integrity marker, not identity authentication or a digital signature. See [Script approval](docs/SCRIPT_APPROVAL.md).

## Usage

After installation, ask your Agent:

```text
Use $hbg-life-simulation to turn the following Chinese life story into a
1920x1080 realistic-comic narrative video. Show me the complete final script
first and stop until I approve it. Then generate the character anchor and wait
again. Do not render the final MP4 until I approve the Studio preview.
```

The skill uses external HyperFrames (Apache-2.0) rather than bundling or replacing an existing installation. Edge TTS and ImageGen require network services and may transmit narration text or image prompts. Review [Security and privacy](docs/SECURITY_PRIVACY.md) before processing sensitive material.

## Documentation

- [中文说明](README.zh-CN.md)
- [Installation and updates](docs/INSTALLATION.md)
- [Workflow and quality gates](docs/WORKFLOW.md)
- [Script approval model](docs/SCRIPT_APPROVAL.md)
- [Dependency policy](docs/DEPENDENCIES.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Security and privacy](docs/SECURITY_PRIVACY.md)
- [Contributing](CONTRIBUTING.md)

This repository contains the skill and deterministic helpers only. It does not include user stories, generated media, model weights, API keys, or finished videos. The skill is MIT licensed; third-party components retain their own licenses.
