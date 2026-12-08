# GitHub Actions

Run every job on a Blacksmith runner, never a GitHub-hosted one (`ubuntu-latest`, `ubuntu-24.04`, …). GitHub-hosted minutes bill to the highbeamco org; Blacksmith is cheaper and faster.

- Default: `runs-on: blacksmith-2vcpu-ubuntu-2404`.
- Heavier jobs: `blacksmith-4vcpu-ubuntu-2404` or `blacksmith-8vcpu-ubuntu-2404`.
