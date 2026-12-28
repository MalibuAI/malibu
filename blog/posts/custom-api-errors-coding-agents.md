---
title: Custom API errors in Claude Code, Codex and Cursor
headline: Custom API errors, and what they really mean.
category: Guide
date: 2026-12-28
description: We broke the setup on purpose in Claude Code and Codex. What 401, 404, 402, 429 and model errors really mean with a custom API, and how to fix them.
lede: The error on your screen can blame the wrong thing. We put one extra /v1 in Claude Code's address, and it told us the model might not exist. Here is how to find the real cause.
excerpt: We broke the setup on purpose. What 401, 404, 429 and model errors really mean.
keywords: [claude code custom api error, codex custom provider error, custom api 401, custom api 404, anthropic_base_url, model not found]
heroImage: /images/blog/custom-api-errors.jpg
heroAlt: Cards with the error codes 401, 404 and 429, next to the words Custom API errors
draft: false
faq: [{"q":"Why does Claude Code say it does not recognize my model?","a":"With a non-Claude model name, Claude Code prints a notice that it is assuming a context window size. That is a notice, not a failure. If the request also fails, look at the line after it."},{"q":"Can I use a local server with Cursor?","a":"Not through a localhost address. Cursor calls custom addresses from its own servers, which cannot reach your computer. Use a public https address, or a tool that sends requests from your machine."},{"q":"Do failed requests cost money?","a":"On Malibu, a request rejected for a bad key, a wrong address or a missing balance never reaches a model, so there are no tokens to bill. Other providers set their own rules."}]
---

A custom API needs three settings: the address, the key and the model name. Most setup errors come from one of them. The hard part is that your tool may not name the right one.

## Start with one request outside the tool

Before you change any setting, ask the API directly:

```bash
curl -sS https://api.malibu.tech/v1/chat/completions \
  -H "Authorization: Bearer $MALIBU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"deepseek-v4.1-flash-1214","max_tokens":32,"messages":[{"role":"user","content":"Reply OK"}]}'
```

For another provider, change the address, the key and the model.

- **You get a reply:** the key, address and model work. The problem is in the tool's settings.
- **You get an error:** the problem is not the tool. Fix the code you see here first.

This one step cuts the problem in half.

## What we saw when we broke it on purpose

On December 28, 2026, we ran Claude Code 2.1.354 and Codex CLI 0.133.0 against our own API, each time with a wrong setting.

**Claude Code, wrong key:**

```
Failed to authenticate. API Error: 401 Invalid API key
```

Clear and correct.

**Claude Code, address ending in `/v1`:**

```
There's an issue with the selected model (deepseek-v4.1-flash-1214).
It may not exist or you may not have access to it.
```

This is the misleading one. The model name was fine. Claude Code adds `/v1/messages` to the address itself, so the request went to `/v1/v1/messages`, which does not exist. If you see this message, check the address before you change the model.

**Claude Code, a host that does not exist:**

```
API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)
```

**Codex, address without `/v1`:**

```
unexpected status 404 Not Found: Not Found, url: https://api.malibu.tech/responses
```

Codex prints the full address it called, so read the end of that line. The `/v1` is missing.

**Codex, key not loaded:**

```
Missing environment variable: `MALIBU_API_KEY`.
```

![Claude Code needs the address without /v1, because it adds /v1/messages itself. Codex, Cursor, OpenCode and Cline need the address with /v1.](/images/blog/custom-api-base-url.webp)

## 404: the address

The rule depends on the tool:

- **Claude Code:** no `/v1`. On Malibu, that is `https://api.malibu.tech`.
- **Codex, Cursor, OpenCode, Cline and most others:** with `/v1`. On Malibu, that is `https://api.malibu.tech/v1`.

Do not add `/chat/completions` or `/messages` yourself. If the address is right and you still get a 404, copy the model ID again from your provider's list. A display name such as "DeepSeek V4.1 Flash 1214" is usually not the ID.

## 401: the key

Our API returns two different codes, and they need different fixes:

- **`missing_bearer_token`:** no key arrived. The tool did not load it.
- **`invalid_api_key`:** a key arrived, but it is wrong.

The usual causes:

1. **The variable is set in another terminal.** Set it again in the terminal you start the tool from.
2. **An old key is still loaded.** Clear the variable, remove old lines from your shell startup file, and add the new key.
3. **The key is in the wrong variable.** Claude Code sends `ANTHROPIC_AUTH_TOKEN` as a bearer token and `ANTHROPIC_API_KEY` as `x-api-key`. Some providers accept only one. After a 401, [Anthropic suggests](https://code.claude.com/docs/en/llm-gateway-connect) switching to the other one if you guessed.

## 402 and 403: the account

The key works, but the account cannot use this model.

- **402** usually means nothing pays for the request. It can also mean the key reached its own spending limit, so read the code first. On Malibu, the [Unlimited Plan](https://malibu.tech/unlimited/) covers `deepseek-v4.1-flash-1214`, and other paid models need a [balance](https://malibu.tech/console/balance/).
- **403** usually means the key was revoked or is not allowed to use the model.

Trying again does not help with either.

## 429: too much at once

A 429 can mean too many requests at the same time, or an allowance that has run out for now. Read the code in the reply. If there is a `Retry-After` header, wait for that time.

Subagents are a common cause, because each one sends its own requests. A Malibu Unlimited seat runs 5 at a time. Up to 2 more wait as long as 10 seconds, and any others get a 429.

## 500, 502, 503 and timeouts

These are usually not your settings. Wait a moment and try again.

Your tool already retries. Claude Code tries again [up to 10 times](https://code.claude.com/docs/en/env-vars) by default, and Codex [4 times for a request and 5 for a dropped stream](https://learn.chatgpt.com/docs/config-file/config-reference). When you finally see the error, give it a few minutes before you press Enter again.

## Three traps

**Codex ignores `OPENAI_BASE_URL`.** In our test, Codex CLI 0.133.0 called `api.openai.com` even with that variable set to our address. Set Malibu as a provider instead. The steps are in our [Codex guide](/blog/codex-usage-limit-reached/).

**Codex speaks only one format.** Its docs list `responses` as the [only supported value](https://learn.chatgpt.com/docs/config-file/config-reference) for `wire_api`. A provider that offers only `/chat/completions` will not work in Codex, whatever address you enter.

**Cursor's override covers every model.** A reply on [Cursor's forum](https://forum.cursor.com/t/the-custom-override-of-the-openai-base-url-is-unusable/152675) calls this a known limitation: the custom address applies to all models, not only yours. If the built-in models stop working, turn the override off.

## Still stuck?

Our [error table](https://malibu.tech/docs/guides/troubleshooting) lists the codes our API returns and the fix for each. You can also ask in [Discord](https://malibu.tech/discord). Send the tool, the model and the error code, but never the key.

Starting again is often quicker than repairing. The [setup guides](https://malibu.tech/docs/integrations) have the right address for each tool.

When an error does not make sense, check the address first. It is the setting your tool is least likely to blame.
