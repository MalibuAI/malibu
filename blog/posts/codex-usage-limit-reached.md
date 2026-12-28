---
title: Codex usage limit reached? What to do next
headline: Codex usage limit reached? What to do next.
category: Guide
date: 2026-12-28
description: Which Codex limits your ChatGPT plan has, how to check the reset time, what a smaller model does for you, and how to keep a second Codex command ready.
lede: Check which limit you hit before you do anything else. A five-hour limit is often worth waiting out. A weekly one usually is not. Here is how to tell, and how to keep working either way.
excerpt: Which limit you hit, what a saved reset or smaller model does, and how to keep working.
keywords: [codex usage limit reached, codex weekly limit, codex 5 hour limit, codex limit reset, codex cli custom provider]
heroImage: /images/blog/codex-usage-limit.jpg
heroAlt: A terminal window with an almost empty usage bar, next to the words Codex limit reached?
draft: false
faq: [{"q":"Does using ChatGPT take away from my Codex usage?","a":"It can. OpenAI says ChatGPT and Codex share one included allowance on Pro, on Plus accounts with shared usage, and on eligible Business seats. Text replies on Instant do not use it."},{"q":"Can OpenAI support reset my limit?","a":"No. OpenAI's help center says support does not reset ChatGPT or Codex usage limits."},{"q":"Will codex-malibu change my ChatGPT plan or login?","a":"No. It is an alias that picks another provider for that one session. Plain codex still opens with your ChatGPT login and your usual model."}]
---

Codex runs on the allowance in your ChatGPT plan. When it runs out, you can wait, use a saved reset, pay for more, or move the work to another provider. The right choice depends on the limit you hit.

## Which limit does your plan have?

[OpenAI's help center](https://help.openai.com/en/articles/20001625) lists them by plan:

- **Plus and Business Standard:** a five-hour limit and a weekly limit
- **Pro and Business Premium:** a weekly limit only
- **Go:** [a monthly allowance](https://help.openai.com/en/articles/20001498)

On Plus, Pro and eligible Business seats, ChatGPT and Codex can [share one allowance](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan). Work you do in ChatGPT can leave less for your terminal.

## When does it reset?

Open **Settings > Usage** in ChatGPT for your remaining allowance and your own reset times. In an open Codex session, you can also enter `/status`.

The five-hour period does not run on a fixed clock. After one ends, [your next request starts the next one](https://help.openai.com/en/articles/20001516). Starting a new chat does not reset anything.

## Your options at the limit

**Check for a saved reset.** OpenAI sometimes gives accounts a reset to keep for later. In Codex CLI, enter `/usage` and select [**Redeem reset**](https://help.openai.com/en/articles/20001498) if you have one. If the option is missing, look in the desktop app or on the web. It brings each limit it covers back to 100%, so it is worth most when you are nearly empty. Saved resets expire, so check the date.

**Wait.** For a five-hour limit, this is often the best answer, and it is free.

**Buy credits.** Eligible Plus and Pro users can add credits without changing plans. They [expire 12 months after purchase](https://help.openai.com/en/articles/12642688), or after 180 days for recent purchases in Japan, and are normally non-refundable. If you turn on automatic reload, set the monthly limit too.

**Use an API key.** Codex then bills at [standard API prices](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) instead of using your plan.

**Move the routine work.** Tests, renames and small fixes can go to another model, and your allowance waits for the hard problems.

![Four options at a Codex limit. Saved reset: when you have one and are nearly empty. Wait: for a five-hour limit. Credits: when the task must stay on an OpenAI model. Second command: for routine work and weekly limits.](/images/blog/codex-limit-options.webp)

## Does a smaller model help?

Before the limit, yes. After it, not much.

OpenAI says that [switching models does not restore a shared allowance](https://help.openai.com/en/articles/20001516). But a smaller model can use much less of it. For Business Standard, OpenAI estimates 15 to 150 messages per five hours on GPT-6 Sol, and 350 to 3,000 on GPT-6 Luna.

So switch while you still have something left, not when the message appears.

## Keep a second Codex command ready

This setup leaves `codex` exactly as it is. A new command, `codex-malibu`, opens the same Codex on DeepSeek V4.1 Flash 1214.

**1. Get a key.** This signs you in through the browser and saves the key on your computer:

```bash
npm install -g @malibu-ai/sdk
malibu login
```

**2. Add the command.** Put these lines in your shell startup file, then open a new terminal. That file is `~/.zshrc` for zsh. For bash, it is `~/.bash_profile` on macOS and `~/.bashrc` on Linux.

```bash
export MALIBU_API_KEY="$(cat ~/.config/malibu/api_key 2>/dev/null)"
alias codex-malibu='codex -c model_provider=malibu -c model_providers.malibu.name=Malibu -c model_providers.malibu.base_url=https://api.malibu.tech/v1 -c model_providers.malibu.env_key=MALIBU_API_KEY -c model_providers.malibu.wire_api=responses -m deepseek-v4.1-flash-1214'
```

Run `codex-malibu` in your project. Its requests use your Malibu key, so they do not count toward your ChatGPT plan. You need the [Unlimited Plan](https://malibu.tech/unlimited/) or a balance on Malibu.

Do not rely on the `OPENAI_BASE_URL` variable for this. When we tested it in Codex CLI 0.133.0, Codex ignored it and called OpenAI anyway. Setting the provider with `-c`, as above, worked.

Would you rather make Malibu the default? Keep the `export` line from step 2, skip the alias, and run `malibu connect codex --model deepseek-v4.1-flash-1214`. To go back, run `malibu disconnect codex`. If you get an error, our guide to [custom API errors](/blog/custom-api-errors-coding-agents/) explains what each one means.

## Hand the task over

The Codex conversation does not need to move. The files do.

1. While Codex still has some usage left, ask it: "Write HANDOFF.md with the goal, what is done, what is left, the files involved and the test command."
2. Commit your work.
3. Open `codex-malibu` in the same folder and say: "Read HANDOFF.md and do the next step only. Run the tests when you finish."
4. After the reset, open `codex` and ask it to review the diff.

Already locked out? Write the handoff note yourself. Five lines are enough, because the code and the tests carry the rest.

## What should stay on your OpenAI model?

Keep difficult debugging, system design and risky changes on the stronger model. DeepSeek 1214 suits work where a test or a quick look shows whether it is right. [Our review](/blog/deepseek-v4-1-flash-1214-for-coding/) has the independent scores, including the ones where it loses.

## What it costs on Malibu

The [Unlimited Plan](https://malibu.tech/unlimited/) is $29 a month for 5 requests at a time, with no five-hour or weekly lockouts, no monthly token cap and no overage bill. On very heavy days, requests slow down instead of stopping.

A day costs $1 to try, once per card and account. It renews at $29 a month unless you cancel within the 24 hours. If you code only now and then, [paying per token](https://malibu.tech/plans/) may be cheaper.

## Make your Codex limit last longer

- Name the files you mean, so Codex does not search the whole project.
- Turn off MCP servers you are not using. Each one adds context to your requests.
- Keep `AGENTS.md` short, and move details into files inside the folders they describe.
- Use a smaller model for small jobs from the start.

These follow [OpenAI's own advice](https://learn.chatgpt.com/docs/pricing). The best time to set up the second command is before you need it.
