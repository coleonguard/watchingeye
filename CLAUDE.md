# Working on watchingeye

- Tests: `pnpm build && pnpm test`; types: `pnpm typecheck`.
- **Docs:** if you change something a doc in `docs.yaml` describes, update that doc in the same change, and keep it no longer than its limit (delete what is gone; link instead of repeating). Never hand-edit a `<!-- generated:… -->` block. If no doc update is needed, say `docs: n/a` in the PR or commit. Rules: Slightly-Autonomous/.github `standards/DOCUMENTATION.md`.
