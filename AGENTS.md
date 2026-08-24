# AccessPulse contributor guidance

- Read `docs/architecture.md` and `docs/security.md` before modifying core scanning code.
- Plan before making multi-file architectural changes; keep diffs scoped.
- Never weaken SSRF or tenant-isolation checks to make tests pass.
- Run lint, typecheck, and relevant tests after changes.
- Never commit secrets; use `.env.example` for safe placeholders.
- Update docs when architecture changes.
- Use UTC internally.
- Use structured errors rather than arbitrary strings.
- Preserve the product disclaimer: automation is not a compliance certificate, catches only a subset of issues, and knowledgeable human evaluation is required.
