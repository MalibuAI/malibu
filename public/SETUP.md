# Malibu agent setup

Paste the prompt below into Claude Code, Cursor, Codex, Pi, OpenCode, or Hermes.
Your agent shows you a link and a code. You sign in and approve in your browser,
and the agent saves its own API key and writes its own provider config.
It needs a macOS or Linux shell (on Windows, run the agent inside WSL).

Your agent sets up `deepseek-v4.1-flash-1214` unless you name another model. The
Unlimited Plan covers `deepseek-v4.1-flash-1214` for a flat monthly price: start
it yourself at https://malibu.tech/unlimited/, before or during setup. A Malibu
Pass covers the same model up to a monthly limit; you can buy one at
https://malibu.tech/passes/ while seats are open. You can also add a balance in
the Console and pay as you go, which covers the other paid models too. If your
account has none of these, your agent stops and tells you where to add one.

`deepseek-v4.1-flash-1214` and other routed models without `-tee` in the name
send your prompts over TLS to outside inference hosts, which apply their own
retention. For hardware-isolated inference, name a `-tee` model (pay as you go).

The key belongs to your account. You can see it, revoke it, or create another
one at https://malibu.tech/console/keys/.

## The prompt

```text
Set me up with Malibu as a model provider. Follow these steps exactly. Never
print the API key, never read any file in ~/.config/malibu/ into this chat,
and never write the key itself into any file other than
~/.config/malibu/api_key. Never start a trial, buy a plan or pay for me, and
never switch models on your own.

1. Start a sign-in. Replace MY_AGENT with one of: claude-code, cursor, codex,
   pi, opencode, hermes, other. Run it as one command. It prints a link and a
   code, never the key.

   ( umask 077
     mkdir -p ~/.config/malibu && cd ~/.config/malibu || exit 1
     if [ -e api_key ]; then echo "api_key already exists"; exit 3; fi
     if [ -s reply.json ] && ! grep -q '"error"' reply.json; then echo "unfinished reply"; exit 6; fi
     rm -f start.json device.json reply.json
     http=$(curl -sS --max-time 30 -o start.json -w '%{http_code}' \
       -X POST https://api.malibu.tech/v1/auth/device/start \
       -H 'Content-Type: application/json' \
       -d '{"client_name":"MY_AGENT"}')
     echo "HTTP $http"
     if [ "$http" = 200 ]; then
       echo >> start.json
       sed -nE 's/.*"device_code"[[:space:]]*:[[:space:]]*"([^"]+)".*/{"device_code":"\1"}/p' start.json > device.json
       sed -nE 's/.*"verification_uri_complete"[[:space:]]*:[[:space:]]*"([^"]+)".*/Link: \1/p' start.json
       sed -nE 's/.*"user_code"[[:space:]]*:[[:space:]]*"([^"]+)".*/Code: \1/p' start.json
     elif [ -f start.json ]; then
       cat start.json
     fi
     rm -f start.json
   )

   - HTTP 200: show me the link and the code. Tell me to open the link, sign in,
     check that the code matches, and approve within 10 minutes. Then go
     straight to step 2; do not wait for me to reply.
   - "api_key already exists": stop. Tell me a key is already saved and ask
     whether to keep it (go to step 3) or move it aside myself first.
   - "unfinished reply": stop. Tell me ~/.config/malibu/reply.json may hold a key
     from an earlier sign-in. Ask me to check it myself: move the key into
     ~/.config/malibu/api_key if there is one, then delete reply.json. Do not
     open the file.
   - HTTP 429 or 503: stop and tell me to try again in a few minutes.
   - HTTP 000, or no HTTP line at all: the network request or the file write
     failed. If you run in a sandbox, ask me to allow network access and
     writes to ~/.config/malibu, then run step 1 once more. Otherwise stop and
     tell me.
   - Anything else: tell me error.code and error.message from the printed
     reply, then stop.

2. Collect the key. This waits up to about 90 seconds for my approval. Run it as
   one command.

   ( umask 077
     cd ~/.config/malibu || exit 1
     if [ -e api_key ]; then echo "api_key already exists"; exit 3; fi
     if [ -s reply.json ] && ! grep -q '"error"' reply.json; then echo "unfinished reply"; exit 6; fi
     if [ ! -s device.json ]; then echo "no sign-in started"; exit 1; fi
     n=0
     while [ "$n" -lt 15 ]; do
       n=$((n + 1)); sleep 6
       http=$(curl -sS --max-time 20 -o reply.json -w '%{http_code}' \
         -X POST https://api.malibu.tech/v1/auth/device/poll \
         -H 'Content-Type: application/json' --data-binary @device.json)
       if [ "$http" = 200 ]; then
         rm -f device.json
         sed -nE 's/.*"api_key"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' reply.json > api_key
         if [ ! -s api_key ]; then
           rm -f api_key
           echo "key not saved; the reply is kept in ~/.config/malibu/reply.json"
           exit 4
         fi
         rm -f reply.json; echo "approved, key saved"; exit 0
       fi
       err=$(sed -nE 's/.*"error"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' reply.json 2>/dev/null)
       rm -f reply.json
       case "$err" in
         access_denied|expired_token|invalid_grant) rm -f device.json; echo "$err"; exit 5 ;;
         slow_down) sleep 6 ;;
       esac
     done
     echo "still waiting (last HTTP $http)"
   )

   - "approved, key saved": go to step 3.
   - "still waiting (last HTTP 000)": the network request failed. Handle it like
     HTTP 000 in step 1, but run step 2 again, not step 1.
   - "still waiting" with any other status: show me the link and the code again
     and run step 2 once more. If it still says this, stop and ask me to tell you
     when I have approved, then run step 2 again.
   - access_denied: stop. Tell me the sign-in was denied.
   - expired_token: tell me the code expired and ask whether to start again from
     step 1.
   - invalid_grant or "no sign-in started": ask whether to start again from
     step 1. If I already approved, tell me to revoke the unused key at
     https://malibu.tech/console/keys/.
   - "key not saved": stop. Tell me to move the key out of
     ~/.config/malibu/reply.json into ~/.config/malibu/api_key myself. Do not
     open the file.
   - "api_key already exists" or "unfinished reply": handle it as in step 1.

3. Make the key available to new shells. Add this exact line, with the single
   quotes, to the startup file of my login shell (~/.zshrc for zsh; for bash,
   ~/.bash_profile on macOS and ~/.bashrc on Linux), unless the file already
   mentions config/malibu/api_key:

   echo 'export MALIBU_API_KEY="$(cat ~/.config/malibu/api_key 2>/dev/null)"' >> STARTUP_FILE

   Your shell may not keep variables between commands, so every command below
   reads the key from the file itself.

4. Pick a model from the list this command prints. If I named a model, use
   exactly that one; if it is not in the list, ask me which one to use. If I did
   not name one, use deepseek-v4.1-flash-1214 if it is in the list, because the
   Unlimited Plan and Malibu Pass cover it. Otherwise ask me which one to use. It must be
   a chat model, not an image, video, audio or embedding model, and its id may
   contain only letters, digits and . _ : / - characters. If I did not name a
   model and you are already set up for Malibu with a different one, ask me
   before you replace it:

   curl -sS https://api.malibu.tech/v1/models \
     -H "Authorization: Bearer $(cat ~/.config/malibu/api_key)"

5. Configure yourself. Always use https://api.malibu.tech/v1 as the base URL.
   Reference the key through $MALIBU_API_KEY or the file, never the raw key.
   Merge into existing config files and keep my other providers.
   Write the lines and files below with your file-editing tool, exactly as shown
   with MODEL replaced, not with echo.
   - Claude Code: create a separate claude-malibu command and leave my normal
     claude command alone. Never export ANTHROPIC_ variables in a startup file
     and never edit ~/.claude/settings.json.
     Write this file as ~/.local/bin/claude-malibu, without the indentation.
     Replace MODEL with the model id and CONTEXT with that model's
     context_length from step 4 (digits only). Then run
     chmod 755 ~/.local/bin/claude-malibu

     #!/bin/sh
     # Claude Code on Malibu. The normal claude command is not changed.
     key=$(cat "$HOME/.config/malibu/api_key" 2>/dev/null)
     if [ -z "$key" ]; then
       echo "claude-malibu: no API key in ~/.config/malibu/api_key" >&2
       exit 1
     fi
     model=MODEL
     # The model's context_length from https://api.malibu.tech/v1/models
     context=CONTEXT
     unset ANTHROPIC_API_KEY CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX
     export ANTHROPIC_BASE_URL=https://api.malibu.tech
     export ANTHROPIC_AUTH_TOKEN="$key"
     export ANTHROPIC_MODEL="$model"
     export ANTHROPIC_DEFAULT_OPUS_MODEL="$model"
     export ANTHROPIC_DEFAULT_SONNET_MODEL="$model"
     export ANTHROPIC_DEFAULT_HAIKU_MODEL="$model"
     export ANTHROPIC_SMALL_FAST_MODEL="$model"
     export CLAUDE_CODE_SUBAGENT_MODEL="$model"
     export CLAUDE_CODE_MAX_CONTEXT_TOKENS="$context"
     export CLAUDE_CODE_AUTO_COMPACT_WINDOW="$context"
     exec claude "$@"

     If the file already exists and contains api.malibu.tech, change only its
     model and context lines. If it exists without that, leave it and tell me.
     Then check three things:
     - If my startup file defines a claude-malibu alias, ask me before you
       remove it. The alias would hide the new command.
     - If ~/.local/bin is not on my PATH, add this line to my startup file:
       export PATH="$HOME/.local/bin:$PATH"
     - Run grep -cE 'ANTHROPIC_|CLAUDE_CODE_' ~/.claude/settings.json and do not
       print the file. If the count is above 0, tell me that settings in that
       file can override claude-malibu.
     Tell me to open a new terminal and run claude-malibu.
   - Codex: create a separate codex-malibu command and leave my normal codex
     command and ~/.codex/config.toml alone. Do not use OPENAI_BASE_URL, because
     Codex can ignore it. Add this alias, on one line, to the same startup file
     as in step 3, then tell me to open a new terminal and run codex-malibu:
     alias codex-malibu='codex -c model_provider=malibu -c model_providers.malibu.name=Malibu -c model_providers.malibu.base_url=https://api.malibu.tech/v1 -c model_providers.malibu.env_key=MALIBU_API_KEY -c model_providers.malibu.wire_api=responses -m MODEL'
     If the file already defines codex-malibu and that line contains
     api.malibu.tech, replace it with this line. If the old line also had
     options or commands of my own, show me both lines and ask first. If it does
     not contain api.malibu.tech, leave it and tell me.
   - OpenCode: add a "malibu" provider to ~/.config/opencode/opencode.json with
     npm "@ai-sdk/openai-compatible", options.baseURL
     https://api.malibu.tech/v1, options.apiKey "{env:MALIBU_API_KEY}", and a
     models entry for the model id.
   - Pi: add a "malibu" provider to ~/.pi/agent/models.json with baseUrl
     https://api.malibu.tech/v1, api "openai-completions", apiKey
     "$MALIBU_API_KEY", and a models entry for the model id.
   - Hermes: on Hermes >= 0.22.5, run `hermes plugins install malibu`, keep
     MALIBU_API_KEY loaded from ~/.config/malibu/api_key (never inline the raw
     key into files), and launch `hermes --provider malibu` (or select Malibu
     in `hermes model`). On older Hermes versions or if catalog install is
     unavailable, tell me the OpenAI base URL https://api.malibu.tech/v1, the
     model id, and that my API key is in ~/.config/malibu/api_key.
   - Cursor: tell me the settings to enter by hand: OpenAI base URL
     https://api.malibu.tech/v1, the model id, and that the API key is in
     ~/.config/malibu/api_key (I will copy it myself). In Cursor, prefix Claude
     model IDs with `anthropic/` (such as `anthropic/claude-sonnet-5.5`) so
     Cursor routes them to Malibu instead of official Anthropic APIs.

6. Test it with one short request. This prints only the HTTP status and, if the
   request failed, the error code:

   curl -sS --max-time 60 -w '\nHTTP %{http_code}\n' https://api.malibu.tech/v1/chat/completions \
     -H "Authorization: Bearer $(cat ~/.config/malibu/api_key)" \
     -H "Content-Type: application/json" \
     -d '{"model":"MODEL","messages":[{"role":"user","content":"Say ok"}],"max_tokens":8}' |
     sed -nE -e 's/.*"code"[[:space:]]*:[[:space:]]*"([A-Za-z0-9_.-]{1,64})".*/Error: \1/p' -e '/^HTTP [0-9]+$/p'

   - HTTP 200: done. Go to step 7.
   - HTTP 402 with key_budget_exceeded: stop. Tell me this key has reached its
     spending budget and that I can raise it at
     https://malibu.tech/console/keys/.
   - Any other HTTP 402, or HTTP 403 with routed_model_billing_unsupported: the
     key works, but my account has no plan or balance that covers this model.
     Stop and wait for my answer. Do not switch models on your own, and never
     start a trial or pay for me. Tell me which files you changed, that setup is
     not finished, and my choices:
     - Start the Unlimited Plan at https://malibu.tech/unlimited/ ($1 for the
       first 24 hours, one trial per account and card, then $29 a month until I
       cancel). It covers only deepseek-v4.1-flash-1214. If the model is a
       different one, say that I would also switch to that model.
     - Add a balance at https://malibu.tech/console/balance/ and pay as I go.
     - Get a Malibu Pass at https://malibu.tech/passes/ if seats are open:
       $4.99 a month, or $9.99 for Pass Plus, by card, renewing until I cancel.
       The page says who can buy. It also covers only deepseek-v4.1-flash-1214,
       so if the model is a different one, say that I would also switch to it.
     If I say I already have a plan or a Malibu Pass, ask me to check that it is
     on the account that owns this key.
     Remind me to pay from the account that owns this key. That account lists
     the key at https://malibu.tech/console/keys/.
     When I say I have paid, run this step again. If it fails the same way, wait
     a minute and run it once more. If it still fails, do not suggest paying
     again: ask me to check that the plan or balance shows on the account that
     owns this key.
     If I choose another model, update the config from step 5 first, including
     its context length, then run this step again.
   - HTTP 429 with quota_exhausted: stop. Tell me the free daily allowance is
     used up or not active on this account. My choices are the Unlimited Plan
     at https://malibu.tech/unlimited/, which covers only
     deepseek-v4.1-flash-1214, a balance at
     https://malibu.tech/console/balance/, or waiting for the daily reset. Wait
     for my answer.
   - HTTP 401: stop and tell me. Do not print or inspect the key file.
   - Anything else: tell me the HTTP status and the error code, then stop.

7. Tell me the files you changed and the model you configured. Tell me that use
   is billed to my balance unless the Unlimited Plan or a Malibu Pass is active
   on this account and covers this model. If I have a Malibu Pass, tell me that
   requests stop at its daily or monthly limit unless I turned on pay-as-you-go
   for it in the Console. Remind me that the key is in
   ~/.config/malibu/api_key, that I can revoke it at
   https://malibu.tech/console/keys/, and that I can add a balance at
   https://malibu.tech/console/balance/.
```

## What the sign-in does

It is the OAuth device flow (RFC 8628). `POST /v1/auth/device/start` returns a
link and a short code. `POST /v1/auth/device/poll` returns a new API key once,
after you approve the code at https://malibu.tech/console/connect.

- Approve only a code you just asked for, and only if it matches the one your
  agent shows. The key it creates can spend your balance.
- Codes expire after 10 minutes.
- The sign-in itself needs no card.
- Models on the community Apple Silicon pool are served by admitted community
  Macs that process prompts in host memory; they are not a hardware TEE.

To build this into your own app, see
https://malibu.tech/docs/guides/app-integrations.

## Already have a key?

Skip the sign-in and point any OpenAI-compatible client at
`https://api.malibu.tech/v1` with your `mp_` key. Per-agent snippets are at
https://malibu.tech/console/keys/.
