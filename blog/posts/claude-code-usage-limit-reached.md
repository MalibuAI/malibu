---
title: Claude Code usage limit reached? How to keep coding
headline: Claude Code usage limit reached? How to keep coding.
category: Guide
date: 2026-12-28
description: Which Claude Code limit you hit, when it resets, whether switching models helps, and how to keep a second coding command ready for the wait.
lede: Read the message before you do anything else. If it says session or weekly, switching models will not help. If it says Opus or Sonnet, it will. Here is what each limit means, and how to keep working while you wait.
excerpt: Which limit you hit, when it resets, and how to keep working without waiting.
keywords: [claude code usage limit reached, claude code session limit, claude code weekly limit, claude code limit reset]
heroImage: /images/blog/claude-code-usage-limit.jpg
heroAlt: A setting sun marked 5 h, with most of its rays lit, next to the words Usage limit reached?
draft: false
faq: [{"q":"Does the claude.ai website use the same limit as Claude Code?","a":"Yes. Anthropic counts usage in Claude chat, Claude Code and Claude Desktop toward the same plan limits, so a long chat in the browser leaves less for your terminal."},{"q":"Will claude-malibu change my Claude subscription?","a":"No. It is a separate command with its own key and address. Your normal claude command, login and plan stay as they are."},{"q":"Can the weekly limit run out before the session limit?","a":"Yes. Usage counts toward both at once, and Anthropic says one heavy burst, such as a large group of subagents, can use up the week before the session resets."}]
---

Claude Code tells you which limit you hit and when it resets. The messages look alike, but they need different fixes.

## Which limit did you hit?

These are the messages in [Anthropic's error reference](https://code.claude.com/docs/en/errors#youve-hit-your-session-limit):

- **"You've hit your session limit"**: the five-hour limit. It covers every model, so `/model` does not bring access back.
- **"You've hit your weekly limit"**: also covers every model. Switching does not help here either.
- **"You've hit your Opus limit"** or **"You've hit your Sonnet limit"**: covers that model family only. Run `/model`, pick a model outside the family, and carry on.

![The session limit covers all models and resets 5 hours after your first message. The weekly limit covers all models and resets at a fixed time. The Opus or Sonnet limit covers one model family, so switching with /model helps.](/images/blog/which-claude-code-limit.webp)

One cost to know about: after a model switch, the next request re-reads the whole conversation without the cache. In a long session, that first request uses more of your plan than usual.

## When does it reset?

- **Session:** five hours after the first message of that session. It is not a fixed time of day.
- **Weekly:** at a fixed time each week that [Anthropic assigns to your account](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work).

The message shows your exact time. `/usage` shows how much of each limit is left, so you can check before you start something big.

## Your options at the limit

**Wait.** Since version 2.1.234, Claude Code can [wait and continue by itself](https://code.claude.com/docs/en/interactive-mode#wait-for-a-usage-limit-to-reset) after the reset. Keep the session open. This is the best choice when the reset is close and the task needs Claude.

**Buy usage credits.** Run `/usage-credits`. They are [billed at standard API rates](https://support.claude.com/en/articles/12429409-extra-usage-for-paid-claude-plans), separately from your subscription. Set a monthly spend limit first.

**Upgrade.** [Anthropic lists](https://claude.com/pricing) Max at five times the Pro limits. Ultra has ten times Pro's weekly limit and, for verified accounts, no five-hour limit.

**Switch the routine work to another model.** Tests, renames, small fixes and reading files can often go somewhere else, and your Claude limit is still there when a hard problem comes up.

## Keep a second command ready

This is the setup from our guide: `claude` stays exactly as it is, and `claude-malibu` opens the same Claude Code interface on DeepSeek V4.1 Flash 1214.

Paste this into Claude Code before you hit a limit:

```
Set me up with Malibu by following https://malibu.tech/SETUP.md. Use the model deepseek-v4.1-flash-1214.
```

Already at the limit? Claude Code cannot run the prompt for you, so follow the [manual steps](https://malibu.tech/docs/integrations/claude-code#manual-setup). There are three.

The new command sends its own key, so its requests do not count toward your Claude plan. You need the [Unlimited Plan](https://malibu.tech/unlimited/) or a balance on Malibu.

Anthropic does not [support non-Claude models in Claude Code](https://code.claude.com/docs/en/llm-gateway), so this is your own setup, and we help with it if you get stuck. Prefer another tool? The same model works in [OpenCode, Codex and Cline](https://malibu.tech/docs/integrations). If Codex stopped you too, read [what to do at a Codex limit](/blog/codex-usage-limit-reached/).

DeepSeek is not as strong as Claude on the hardest problems. That is why we suggest splitting the work, not replacing Claude. [Our review of 1214](/blog/deepseek-v4-1-flash-1214-for-coding/) shows which jobs suit it.

## Hand the task over without starting again

Do this while Claude still has some usage left, for example when Claude Code warns you that most of your session is gone:

1. Ask Claude: "Write HANDOFF.md with the goal, what is done, what is left, the files involved and the command that runs the tests."
2. Commit your work, so you can compare or undo anything that comes next.
3. Open `claude-malibu` in the same folder and say: "Read HANDOFF.md and do the next step only. Run the tests when you finish."
4. When your limit resets, open `claude` and ask it to review the diff.

The last step matters most. Claude checks the finished work, which is usually a smaller job than writing it all.

## What you get on Malibu

The [Unlimited Plan](https://malibu.tech/unlimited/) is $29 a month for 5 requests at a time. There are no five-hour or weekly lockouts, no monthly token cap and no overage bill. On very heavy days, requests slow down instead of stopping. See how those rules compare with OpenCode Go, Vercel Token Pass, GLM Coding Plan and RouterPlus Pass in [unlimited coding agent API plans in 2027](/blog/unlimited-coding-agent-api-plans-2027/).

A day costs $1 to try, then it renews at $29 a month unless you cancel within the 24 hours.

## Make your Claude limit last longer

- Run `/clear` when you change to an unrelated task. Old context costs tokens on every message.
- Run `/compact` with a hint, such as `/compact keep the API changes`, when a session gets long.
- Lower `/effort` for simple tasks.
- Check `/usage` before you start many subagents. One big burst can use up the week.

A limit message should cost you a minute, not an afternoon. Set up the second command on a day when you do not need it.
