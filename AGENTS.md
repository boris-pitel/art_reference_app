# Project version control

The owner wants all project source and documentation kept in Git, across Painter
Reference and Frame. Unless the user asks otherwise:

- Commit completed, validated source changes in coherent commits before finishing
  a coding task. Include new modules, tests, dependency lockfiles, deployment
  templates, and relevant documentation.
- Check the working tree first. Preserve other work and existing deletions; do
  not reset, discard, or silently mix unrelated unfinished changes.
- Keep credentials, live environment files, private keys, user data, databases,
  generated reports, screenshots, temporary files, dependencies, and build/model
  caches out of commits. Commit safe configuration examples instead.
- Review staged files and check for credentials before committing or pushing.
  This GitHub repository is public.
- Use the current task branch unless a new branch is requested or necessary.
  Push completed commits when the user has authorized publishing to GitHub.
  Never force-push, rewrite shared history, or merge to the release branch as an
  incidental part of saving work.
- Report the commit, push status, relevant checks, and any uncommitted work.

## Frame production deployments

Deploy validated Frame changes to production by default unless the owner
explicitly asks otherwise. Use `movie_db/MAC_HOSTING.md` for the production
topology and rollback precautions. Verify the affected behavior after deploying
and report the live revision.
