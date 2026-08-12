# Security Policy

## Supported versions

Security fixes are applied to the latest release. Users should reproduce an issue against the latest tagged version before reporting it. Older releases may receive a fix only when the issue affects the update path itself.

Version 1.0.0 is published as an annotated Git tag in <https://github.com/luckyxpw/life-script>. Tagged releases publish `hbg-life-simulation-<tag>.zip`, `hbg-life-simulation-<tag>.tar.gz`, and `SHA256SUMS.txt`. The checksum file covers those two named assets, not GitHub's automatic “Source code” downloads. Verify the named asset before running its installer. The installer does not download or verify release archives for you.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting for this repository. If private reporting is unavailable, contact the repository owner through a non-public channel listed on the owner's GitHub profile before opening an Issue.

Include:

- affected release and operating system;
- minimal reproduction steps;
- realistic impact and affected data;
- whether credentials or user media were exposed;
- a suggested mitigation, if known.

Do not include working secrets, private stories, generated media, access tokens, OAuth state, cookies, local account details or third-party user data. Do not test against accounts, machines or services you do not own or have permission to assess.

## Response expectations

The maintainer will acknowledge a complete report when practical, confirm whether it is in scope, coordinate a remediation and publish release notes after users have a reasonable opportunity to update. Please allow time for investigation before public disclosure.

## In scope

- installer downloading or executing untrusted content;
- incorrect checksum claims, staging, rollback or manifest ownership failures;
- doctor output disclosing user-home paths, private environment values or credentials, or performing unexpected telemetry/update-network requests;
- uninstall deleting reused dependencies or user projects;
- secrets or user media written into this public repository by default;
- approval-gate bypasses that allow downstream production after `SCRIPT.md` changes;
- command or path injection in supported scripts.

## Out of scope

- provider outages, quotas or behavior outside this repository;
- issues in HyperFrames, FFmpeg, Edge TTS, image providers or optional models that reproduce without this Skill;
- social engineering that requires an operator to ignore explicit warnings;
- content-quality disagreements without a security impact.

See [Security and privacy](docs/SECURITY_PRIVACY.md) for data-flow and operational guidance.
