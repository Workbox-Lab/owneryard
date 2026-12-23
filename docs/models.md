# Model providers

You bring the model. Owneryard does not include a hosted model key, and it
does not call a model until a route is saved.

## Routes

Settings stores four routes: chat, vision, transcription, and a cheaper route.
Each route is one of:

- `openai-compatible`, with a base URL, a model id, and a key
- `anthropic`, with a model id and a key
- `ollama`, with a base URL. The default in `.env.example` is
  `http://ollama:11434/v1`

The Anthropic route does not transcribe audio. Pick another provider for
speech.

Keys are configuration, not source. On a self-hosted box they belong in the
environment or in the encrypted secrets table. Do not commit them.

## Ollama

```bash
docker compose --env-file .env -f docker/compose.yml -f docker/compose.ollama.yml up -d
```

The image is pinned to `ollama/ollama:0.40.21`. Owneryard does not download a
model for you. Pull the model you want, then put its id in Settings. A local
model is the option that keeps slip text on the machine.

Desktop local mode looks for a native Ollama at `http://127.0.0.1:11434`.
See [desktop local models](desktop-local-models.md). If Ollama is missing, the
local settings screen explains how to install it. The app does not bundle an
installer, does not download a model, and does not switch to a cloud provider.

## What is sent

A chat turn sends the conversation the user is having. Slip reading sends the
slip image to the vision route. That is the documented exception to "do not
send documents to a model". Speech sends the audio to the transcription route.
Logs should keep metadata, not the document and not the key.

If no chat route is saved, the web home says to save one and posts nothing.

## Tests and demos

`WEB_SCRIPTED_INVOICE=1` uses a fixed invoice script instead of a network
model. It looks up a customer named Acme and proposes one invoice. Use it for
the demo recording. Do not point it at a real customer name.

Package tests use a scripted model. They do not need a key.
