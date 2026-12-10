# Contributing to ALTR Studio

Thank you for helping. This file explains how changes get in.

## Before you start

- Open an issue first for anything larger than a small fix, so we can agree on the direction.
- This repository is exported from a private repository. Accepted pull requests are applied there and
  come back here with the next export, so the commit that lands may look different from yours.

## Contributor License Agreement

Every contributor signs the [Contributor License Agreement](CLA.md) once. When you open your first pull
request, a bot asks you to sign by posting this comment:

> I have read the CLA Document and I hereby sign the CLA

The agreement lets the project use your contribution in this repository and in other editions of
ALTR Studio, including ones that are not open source. You keep the copyright of your work.

## Making a change

1. Fork the repository and create a branch.
2. Make the change with tests. Run `pnpm typecheck` and `pnpm test` before you push.
   CI runs them on Ubuntu, macOS and Windows, and all three must pass. Build paths with `node:path`, and
   compare stored or archive paths with `/` separators. A test that checks POSIX file modes (`0o600`) or a
   macOS-only feature states what it expects on Windows, or skips there with a comment that says why.
3. Keep commits focused, and write the commit message as `type(scope): summary`
   (for example `fix(pack): reject a pack whose manifest has no id`).
4. Open a pull request that says what changed and how you tested it.

## Licenses of contributions

Your contribution is licensed under the license of the part you change: the studio application under
AGPL-3.0-only, the SDK packages under Apache-2.0, and the `.ocpack` specification under CC-BY-4.0.
Do not add code, fonts, images or other files whose license does not allow that.
