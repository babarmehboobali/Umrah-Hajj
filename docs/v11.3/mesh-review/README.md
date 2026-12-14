# Model replies

| Model | Status (24 Nov 2026, 20:05 PKT) |
|---|---|
| Claude | Not queried — the only API access on the box is an OpenRouter key, and it has a $0 spending limit (HTTP 403 "Key limit exceeded"). |
| Gemini | Same — OpenRouter 403. |
| DeepSeek | Same — OpenRouter 403. |
| ChatGPT | Same — OpenRouter 403. |
| Perplexity | Same — OpenRouter 403. |

No other API keys exist on the box (no OPENAI/ANTHROPIC/GEMINI/DEEPSEEK/PERPLEXITY variables).
To add a reply: paste `../MESH_REVIEW_PROMPT.md` into the model, save its answer verbatim as `<model>.md` here,
then add its suggestions to the attribution table in `../MESH_HARDENING.md`.
