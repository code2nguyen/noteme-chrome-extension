<!-- c2n:start (managed by `npx c2n-skill install`, edits inside are replaced) -->

## UI: use the c2n components (`c2-*`)

Refresh this block and the c2n skills with the project's installed `@c2n/skill`, through its package manager (`npx @c2n/skill install`, `pnpm exec c2n-skill install`, `yarn c2n-skill install`, `bun run c2n-skill install`), never the unscoped `npx c2n-skill` the marker above names (an older installer looks for that marker).

- For any UI work, even when the task does not mention c2n, use a `c2-*` element instead of a native control (`<button>`, `<input>`, `<select>`, `<textarea>`, `<dialog>`, `<details>`, `<progress>`) or a hand-rolled widget. Find the right one with the c2n MCP tool `search_components` (without it, in the skill's `references/component-catalog.md`). Write plain HTML only when nothing fits, and say so.
- Before writing UI, follow the `c2n-components` skill (`.claude/skills/c2n-components/SKILL.md`); to move the app to a newer c2n version, the `c2n-upgrade` skill beside it.
- Never write a `c2-*` tag, attribute, slot, event or `--c2-*` variable from memory: read it with the c2n MCP tool `get_component` (without it, from `node_modules/@c2n/components/custom-elements.json` of the package that depends on `@c2n/components` (under Yarn Plug'n'Play, which has no `node_modules`, load `@c2n/components/custom-elements.json` with `yarn node` from that package)).
- The c2n hook checks each markup, script or stylesheet file you write with Write, Edit or MultiEdit: fix what it reports, and mark a deliberate native element with a `c2n-ignore` comment. Check a file written another way (a shell command, a generator) with the c2n MCP tool `validate_markup` or `node node_modules/@c2n/mcp/dist/cli.js validate <files or folders>`.
- Before writing a `c2n-workaround` comment or reporting a c2n bug, reproduce it against the real element (a test or the page): reading the built code is not a reproduction. The skill says how to report.

<!-- c2n:end -->

## Before blaming c2n

A `c2n-workaround`, a c2n feedback entry and a `report_issue` draft each claim that c2n is wrong. Prove it first:

1. Reproduce it with a test that fails against the real element, with the markup the c2n docs give (an e2e step, or a
   unit test that renders the element). Reading the built code is not a repro: c2n wraps Lit's decorators
   (`@c2n/core/lit-helper.js` reads `flag="false"` as false), so follow each import to what actually runs.
2. Keep that test. It passes once the workaround is in, and it shows when a newer c2n makes the workaround unneeded.
3. When the c2n docs and your reading of the code disagree, the repro decides. No failing repro: no workaround, and
   nothing reported.

The same holds for a review's finding about c2n: see it fail before you fix it.

## Before opening a pull request

Pull requests target `develop`. Before opening one, review the branch's changes and act on what the reviews find:

1. Run `/code-review` on the branch. Fix the confirmed bugs. For a finding left unfixed, say why (not a real bug, out of scope, or left for a follow-up).
2. Run `/security-review` on the branch and handle its findings the same way.
3. Re-run the checks the fixes touched, then open the pull request. Its description lists what each review found and what was done about it.

Do not open a pull request while either review still has an unanswered finding.
