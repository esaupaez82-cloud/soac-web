# AGENTS.md — Engineering working agreements

## Scope and priorities
- Work only on the repository and task explicitly assigned. Preserve existing architecture, compatible features, historical data and project boundaries. Prioritize functional reliability, security and measurable user value over cosmetic changes.
- Follow current authorized product requirements; do not infer new commercial policies or change prices, terms or approvals. Ask only when a material decision, additional permission, expenditure or risk requires it.

## Execution
1. Read the applicable instructions, existing code, current branch, related pull requests, tests and recent commits. Recover the last verified state; do not restart completed work.
2. Identify the smallest coherent functional change and its dependencies. Coordinate ownership before modifying files another executor may be changing; never overwrite unrelated work or force-push.
3. Implement the change in the assigned development branch or isolated test environment. Reuse existing components and authoritative records; do not introduce a parallel system or duplicate data sources.
4. Run relevant unit, integration, acceptance and regression tests using synthetic data. For persistence, verify read-after-write, idempotency, concurrency, identity and permissions. For UI, test responsive behavior and the actual user workflow. Do not infer a successful action from a configuration or HTTP response alone.
5. If a test fails, investigate, correct and rerun. If blocked, record the exact cause and safe next action; advance independent authorized work where practical.
6. Report in Spanish: scope, branch, commit, changed files, commands/tests actually run, observed results, limitations, evidence and next step. Distinguish implemented, tested, independently verified and accepted. Never invent a result or certify untested functionality.

## Safety and release gates
- Never expose credentials, personal data, customer records, private links or internal evidence in public commits, logs or fixtures. Use synthetic data and approved secret storage.
- Preserve access controls, contact restrictions and data integrity. Do not access or alter live messaging accounts or send real messages/calls for tests. Do not add paid services, expand permissions, delete resources or change production without explicit applicable authorization.
- Keep production stable. Use reviewed changes, reproducible tests and a rollback plan; do not merge or deploy an uncertified change. Independent verification is a separate acceptance step.
- Keep documentation and evidence in the existing approved tracking system; do not create duplicate trackers. State the real executor and verifier; do not claim other agents or tools ran without evidence.

## Completion
Understand → implement → test → correct → verify → record → continue. A task is complete only when its acceptance criteria are met and evidence is recorded; otherwise state the remaining limitation accurately.
