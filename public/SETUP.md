# Malibu agent setup

Paste the prompt below into Claude Code, Cursor, Codex, Pi, OpenCode, or Hermes.
Your agent asks for your email, creates a Malibu account, and writes its own
provider config. No browser, no card. It needs a macOS or Linux shell (on
Windows, run the agent inside WSL).

You get an API key with 1,000,000 free tokens per day on the community Apple
Silicon pool models. Pool requests are served by admitted community Macs that
process prompts in host memory; they are not a hardware TEE. Paid models and
the Confidential TEE routes need a balance, which you can add later in the
Console.

The API key is the account's only credential. There is no password and no
email sign-in, and a lost key cannot be recovered. To use the Console, open
https://malibu.tech/console/keys/ and choose "Paste an API key".

## The prompt

```text
Set me up with Malibu as a model provider. Follow these steps exactly. Never
print the API key, never read any file in ~/.config/malibu/ into this chat,
and never write the key itself into any file other than
~/.config/malibu/api_key.

1. Ask me for my email address and wait for my answer. Do not guess one. If it
   contains anything other than letters, digits, and . _ % + - @, stop and ask
   me to type it again.

2. Create the account. Replace MY_EMAIL with my email and MY_AGENT with one of:
   claude-code, cursor, codex, pi, opencode, hermes, other. Run it as one
   command. It prints the HTTP status and the reply with the key hidden.

   ( umask 077
     mkdir -p ~/.config/malibu && cd ~/.config/malibu || exit 1
     if [ -e api_key ] || [ -e reply.json ]; then echo "api_key already exists"; exit 3; fi
     printf '{"email":"%s","agent":"%s"}' 'MY_EMAIL' 'MY_AGENT' > body.json
     code=$(curl -sS -o reply.json -w '%{http_code}' \
       -X POST https://api.malibu.tech/v1/signup/instant \
       -H 'Content-Type: application/json' --data-binary @body.json)
     echo "HTTP $code"
     if [ "$code" = 201 ]; then
       sed -nE 's/.*"api_key"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' reply.json > api_key
       if [ ! -s api_key ]; then
         rm -f api_key body.json
         echo "key not saved; the reply is kept in ~/.config/malibu/reply.json"
         exit 4
       fi
     fi
     [ -f reply.json ] && sed -E 's/"(api_key|key_prefix)"[[:space:]]*:[[:space:]]*"[^"]*"/"\1":"(hidden)"/g' reply.json
     rm -f body.json reply.json
   )

   - HTTP 201: go to step 3.
   - "key not saved": stop. Tell me to move the key out of
     ~/.config/malibu/reply.json into ~/.config/malibu/api_key myself. Do not
     open the file.
   - "api_key already exists": stop. Tell me a key is already saved and ask
     whether to keep it (go to step 3) or move it aside myself first.
   - HTTP 409 (email_sign_in_required): this email already has a Malibu
     account. No new key was made. Stop and tell me to use my existing key, or
     to open https://malibu.tech/console/keys/ and sign in the way I signed up.
   - HTTP 429 (signup_rate_limited): stop and tell me to try again tomorrow.
   - HTTP 000, or no HTTP line at all: the network request or the file write
     failed. If you run in a sandbox, ask me to allow network access and
     writes to ~/.config/malibu, then run step 2 once more. Otherwise stop and
     tell me.
   - Anything else: tell me error.code and error.message from the printed
     reply, then stop.
   Do not run step 2 again after a 201.

3. Make the key available to new shells. Add this exact line, with the single
   quotes, to the startup file of my login shell (~/.zshrc for zsh; for bash,
   ~/.bash_profile on macOS and ~/.bashrc on Linux), unless the file already
   mentions config/malibu/api_key:

   echo 'export MALIBU_API_KEY="$(cat ~/.config/malibu/api_key 2>/dev/null)"' >> STARTUP_FILE

   Your shell may not keep variables between commands, so every command below
   reads the key from the file itself.

4. Pick a model. Use default_model from the printed reply if it has one.
   Otherwise list the models and take the first id:

   curl -sS https://api.malibu.tech/v1/models \
     -H "Authorization: Bearer $(cat ~/.config/malibu/api_key)"

5. Configure yourself. Always use https://api.malibu.tech/v1 as the base URL.
   Reference the key through $MALIBU_API_KEY or the file, never the raw key.
   Merge into existing config files and keep my other providers.
   Write the alias lines below with your file-editing tool, exactly as shown
   with MODEL replaced, not with echo, and skip any alias the startup file
   already defines.
   - Claude Code: do not change my global environment. Add this alias to the
     same startup file, then tell me to open a new terminal and run
     claude-malibu. It keeps any Anthropic key I already have away from Malibu:
     alias claude-malibu='env -u ANTHROPIC_API_KEY ANTHROPIC_BASE_URL=https://api.malibu.tech ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY" ANTHROPIC_MODEL=MODEL ANTHROPIC_DEFAULT_OPUS_MODEL=MODEL ANTHROPIC_DEFAULT_SONNET_MODEL=MODEL ANTHROPIC_DEFAULT_HAIKU_MODEL=MODEL ANTHROPIC_SMALL_FAST_MODEL=MODEL claude'
   - Codex: add this alias to the same startup file, then tell me to open a
     new terminal and run codex-malibu:
     alias codex-malibu='OPENAI_BASE_URL=https://api.malibu.tech/v1 OPENAI_API_KEY="$MALIBU_API_KEY" codex -m MODEL'
   - OpenCode: add a "malibu" provider to ~/.config/opencode/opencode.json with
     npm "@ai-sdk/openai-compatible", options.baseURL
     https://api.malibu.tech/v1, options.apiKey "{env:MALIBU_API_KEY}", and a
     models entry for the model id.
   - Pi: add a "malibu" provider to ~/.pi/agent/models.json with baseUrl
     https://api.malibu.tech/v1, api "openai-completions", apiKey
     "MALIBU_API_KEY", and a models entry for the model id.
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

6. Test it with one short request and report only the HTTP status and model:

   curl -sS -o /dev/null -w '%{http_code}\n' https://api.malibu.tech/v1/chat/completions \
     -H "Authorization: Bearer $(cat ~/.config/malibu/api_key)" \
     -H "Content-Type: application/json" \
     -d '{"model":"MODEL","messages":[{"role":"user","content":"Say ok"}],"max_tokens":8}'

   - 200: done.
   - 402: that model needs a balance. Try the next model id from step 4, at
     most three times, and update the config from step 5.
   - 401: stop and tell me. Do not print or inspect the key file.

7. Tell me the files you changed and the model you configured. Remind me that
   ~/.config/malibu/api_key is my only credential and that I should back it
   up, and that I can manage the key or add balance at
   https://malibu.tech/console/keys/ with "Paste an API key".
```

## What the signup endpoint does

`POST https://api.malibu.tech/v1/signup/instant` takes
`{"email": "...", "agent": "..."}` and returns a live, revocable API key.

- It never returns a key for an email that already has an account, including
  one created with GitHub. Use the existing account instead.
- Each IP address gets up to 3 signups per day, shared with GitHub signup.
  Further limits apply per network and per email. Disposable inbox domains are
  refused.
- New keys run at 2 concurrent requests and 2 new requests per second until the
  account has a balance.
- The email is not verified and is not linked to GitHub or wallet sign-in.

## Already have a key?

Skip the signup and point any OpenAI-compatible client at
`https://api.malibu.tech/v1` with your `mp_` key. Per-agent snippets are at
https://malibu.tech/console/keys/.
