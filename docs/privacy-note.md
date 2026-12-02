# Privacy and data handling (stub)
- Synthetic/test-mode data only; no real customers or health data.
- Emails and card-like numbers masked in logs and Slack (`receiver/src/mask.js`).
- Test-mode, least-privilege keys; receiver refuses non-`sk_test_` keys.
- No secrets in the repo: `.env` is gitignored, `.env.example` has placeholders, CI runs gitleaks.
