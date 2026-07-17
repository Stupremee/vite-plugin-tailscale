# Publishing

Releases are published to npm only when a version tag such as `v0.1.0` is pushed. The
workflow rejects a tag unless it exactly matches the version in `package.json`.

## One-time bootstrap

1. Confirm that you own the npm account that should own `vite-plugin-tailscale`, enable
   two-factor authentication on it, and verify that the package name is still available.
2. In GitHub, create an environment named `npm` under **Settings → Environments**.
   Add required reviewers if you want every tag publication to require approval. Restrict
   deployment tags to `v*.*.*` if your GitHub plan supports deployment branch/tag rules.
3. Because this package has not been published before, create a short-lived granular npm
   access token that can publish new public packages. Add it as an environment secret named
   `NPM_TOKEN` on the `npm` GitHub environment. Do not add it as a repository-wide secret.
4. Merge these workflows to `main`, then create and push the first tag as described below.
5. After the first publish, open the package on npmjs.com and configure **Trusted
   publishing → GitHub Actions** with these exact values:

   - Organization or user: `Stupremee`
   - Repository: `vite-plugin-tailscale`
   - Workflow filename: `publish.yml`
   - Environment: `npm`
   - Allowed action: `npm publish`

6. Delete the `NPM_TOKEN` environment secret. In the npm package settings, require 2FA and
   disallow token-based publishing. Revoke the temporary npm token. Future releases use
   GitHub OIDC and receive npm provenance automatically.
7. In GitHub branch and tag rules, protect `main` and release tags. Require the CI check on
   pull requests, block force pushes and deletion, and limit who can create `v*` tags.

## Create a release

Start from an up-to-date, clean `main` branch. Set the next version without creating a tag,
review the change, and run the checks:

```bash
git switch main
git pull --ff-only
pnpm version 0.1.0 --no-git-tag-version
pnpm install --lockfile-only
pnpm run check
git add package.json pnpm-lock.yaml
git commit -m "Release v0.1.0"
git push origin main
```

For the initial `v0.1.0` release, `package.json` is already at `0.1.0`; skip the two
version-update commands unless the version has changed.

Wait for CI on `main` to pass. Then tag that exact commit and push only the tag:

```bash
git tag -s v0.1.0 -m "v0.1.0"
git push origin v0.1.0
```

Use `git tag -a` instead of `git tag -s` only if signed Git tags are not configured yet.
The tag push starts `.github/workflows/publish.yml`; ordinary branch pushes and pull
requests cannot publish.

Never reuse or move a release tag. If a release fails after npm accepts it, increment the
package version and create a new tag because npm package versions are immutable.
