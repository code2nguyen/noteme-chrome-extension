<!-- c2n:start (managed by `npx c2n-skill install`, edits inside are replaced) -->

## UI components: use c2n (`c2-*` elements from `@c2n/*`)

This project builds its UI from the c2n web components. **Before writing any UI markup, use a `c2-*` element instead of a native element or a hand-rolled widget**, even when the task does not mention c2n:

- `<button>` → `c2-button` / `c2-icon-button`; `<input>` → `c2-text-field`, `c2-number-input`, `c2-date-input`, `c2-checkbox`, `c2-radio`, `c2-switch`, `c2-slider`; `<textarea>` → `c2-textarea`; `<select>` → `c2-select` / `c2-autocomplete`
- `<dialog>` → `c2-modal` / `c2-sheet`; `<details>` → `c2-details` / `c2-accordion`; `<progress>` → `c2-progress`; a data grid (sorting, selection, many rows) → `c2-table` (a short static `<table>` can stay native); tabs, menus, tooltips, toasts, cards, badges, pagination → their `c2-*` element
- Not listed here? Call the c2n MCP tool `search_components` before concluding none fits. Write plain HTML only when nothing fits, and say so.

Then:

- Never write a `c2-*` tag, attribute, slot, event or `--c2-*` variable from memory. Before using a component, call `get_component` for its API and `get_examples` for markup; call `get_theme` before writing CSS. Without the MCP tools, read `node_modules/@c2n/components/custom-elements.json`.
- Build the child elements a container expects: `get_component` lists them under "Children" (`c2-dashboard` holds `c2-dash-card`, `c2-tabs` holds `c2-tab`).
- Restyle a component only through its documented CSS variables, `--c2-<component>__<part>[__<state>]--<property>`, set on a class or the element. Do not put `border`, `padding`, `background`, `color` or size rules on a `c2-*` host, do not reach into its shadow DOM, and use `::part()` only for parts `get_component` lists.
- Theme once: import `@c2n/components/theme.css` at the app root and set `--c2-theme--*` tokens on `:root`.
- Before finishing, check what you wrote with the MCP tool `validate_markup` (or `npx -y @c2n/mcp validate src`) and fix what it reports. Mark a deliberate native element with a `c2n-ignore` comment.
- When you notice c2n itself could be better (a component bug, a missing feature or component, a workaround or hack you had to write, docs or an MCP answer that is wrong), mark any workaround with a `c2n-workaround: <reason>` comment and ask the developer whether to report it: once per problem, at the end of the task unless it blocks you. If they agree, draft the issue with the MCP tool `report_issue`. Never submit an issue yourself: the developer reviews and submits it.
- The `c2n-components` skill (`.claude/skills/c2n-components/SKILL.md`) has the full workflow. To move the app to a newer c2n version, follow the `c2n-upgrade` skill beside it: it migrates breaking changes and retires the `c2n-workaround`s the new version fixes.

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
